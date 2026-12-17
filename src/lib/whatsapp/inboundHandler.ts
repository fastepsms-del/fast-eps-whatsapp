import { prisma } from "@/lib/db/prisma";
import { logEvent } from "@/lib/logger";
import { mapInboundMessage } from "./inboundMapper";
import { markMessageAsRead, whatsappProvider } from "./client";
import { sendAndRecordReply } from "./sendReply";
import { earliestPriorConversation } from "./priorHistory";
import { applyHumanHandoff, findOrCreateLeadByPhone, touchLeadInbound, touchLeadOutbound } from "@/lib/leads/leadService";
import { recordMessage } from "@/lib/conversation/messageService";
import { getNewLeadsOnlySince, isAiOptedIn, isAiPaused } from "@/lib/aiSwitch";
import { processInboundTurn, qualifyFromConversation } from "@/lib/ai/aiEngine";
import { getQualification } from "@/lib/qualification/qualificationStore";

const STALE_MESSAGE_MS = 10 * 60 * 1000;
const BURST_WAIT_MS = 8000; // espera a sequência de mensagens do cliente acabar

export interface StatusUpdate {
  id: string;
  status: string;
  errors?: Array<{ message?: string }>;
}

export function mapWhatsAppStatus(status: string): "SENT" | "DELIVERED" | "READ" | "FAILED" | "QUEUED" {
  switch (status) {
    case "sent":
      return "SENT";
    case "delivered":
      return "DELIVERED";
    case "read":
      return "READ";
    case "failed":
      return "FAILED";
    default:
      return "QUEUED";
  }
}

export async function handleStatusUpdate(status: StatusUpdate): Promise<void> {
  try {
    await prisma.message.updateMany({
      where: { whatsappMessageId: status.id },
      data: {
        status: mapWhatsAppStatus(status.status),
        errorMessage: status.errors?.[0]?.message ?? null,
      },
    });
  } catch (error) {
    await logEvent({ scope: "webhook", level: "error", message: `Falha ao atualizar status da mensagem ${status.id}: ${String(error)}` });
  }
}

export async function handleInboundMessage(message: Parameters<typeof mapInboundMessage>[0], profileName?: string): Promise<void> {
  const startedAt = Date.now();
  // Idempotência: o provedor pode reenviar o mesmo evento de webhook.
  const alreadyProcessed = await prisma.message.findUnique({ where: { whatsappMessageId: message.id } });
  if (alreadyProcessed) {
    await logEvent({ scope: "webhook", level: "info", message: "Mensagem duplicada (já registrada), ignorada", metadata: { messageId: message.id } });
    return;
  }

  // Precisa ser lido antes de criar o lead: na primeira vez grava "agora" como marco.
  const onlyNewSince = await getNewLeadsOnlySince();
  // Número que ainda não está no painel mas já conversou com a equipe pelo celular: conta como contato antigo
  // (a IA não responde). Só dá para saber consultando o histórico guardado no Evolution.
  let priorConversationAt: Date | null = null;
  if (whatsappProvider() === "evolution" && !(await prisma.lead.findUnique({ where: { phone: message.from }, select: { id: true } }))) {
    priorConversationAt = await earliestPriorConversation(message.from, message);
  }
  let lead = await findOrCreateLeadByPhone(message.from, profileName);
  if (priorConversationAt && lead.createdAt > priorConversationAt) {
    lead = await prisma.lead.update({ where: { id: lead.id }, data: { createdAt: priorConversationAt } });
  }
  if (message.adSource && lead.source === "DESCONHECIDA") {
    lead = await prisma.lead.update({ where: { id: lead.id }, data: { source: message.adSource } });
  }
  await touchLeadInbound(lead.id);

  const mapped = await mapInboundMessage(message);

  const inboundMessage = await recordMessage(lead.id, {
    direction: "INBOUND",
    type: mapped.type,
    content: mapped.content,
    mediaId: mapped.mediaId,
    mediaMimeType: mapped.mediaMimeType,
    whatsappMessageId: message.id,
  });

  await markMessageAsRead(message.id);

  // Se um humano assumiu a conversa, a IA fica em silêncio até a equipe
  // reativar a automação pelo painel administrativo.
  if (lead.humanHandoff) {
    await logEvent({ scope: "webhook", level: "info", message: `Mensagem recebida durante atendimento humano, IA não respondeu`, metadata: { leadId: lead.id } });
    return;
  }

  // A IA só responde o que chega de agora em diante: mensagem antiga (reenvio do
  // provedor, histórico sincronizado ao conectar o número) é só registrada.
  const sentAtMs = Number(message.timestamp) * 1000;
  if (Number.isFinite(sentAtMs) && sentAtMs > 0 && Date.now() - sentAtMs > STALE_MESSAGE_MS) {
    await logEvent({ scope: "webhook", level: "info", message: "Mensagem antiga, IA não respondeu", metadata: { leadId: lead.id } });
    return;
  }

  // Por enquanto a IA só atende quem nunca falou com a gente: lead que já existia é ignorado.
  if (onlyNewSince && lead.createdAt < onlyNewSince && !(await isAiOptedIn(lead.id))) {
    // Contato antigo: a IA só faz follow-up. Se ele respondeu a um follow-up nosso, a equipe assume.
    const answeredFollowUp = lead.lastFollowUpAt && lead.lastFollowUpAt > (lead.lastInboundAt ?? new Date(0));
    if (answeredFollowUp && !lead.humanHandoff) {
      await applyHumanHandoff(lead.id, {
        category: "OUTRO",
        reason: "Cliente antigo respondeu ao follow-up automático — atendente deve assumir a conversa.",
      });
    }
    await logEvent({ scope: "webhook", level: "info", message: "Lead anterior ao início da IA, IA não respondeu", metadata: { leadId: lead.id } });
    return;
  }

  if (await isAiPaused()) {
    await logEvent({ scope: "webhook", level: "info", message: "IA pausada no painel, mensagem registrada sem resposta", metadata: { leadId: lead.id } });
    return;
  }

  // Cliente costuma mandar várias mensagens seguidas (foto, projeto, "gostaria de um orçamento"...).
  // Espera a rajada acabar e só a última dispara a resposta, senão cada mensagem gera uma resposta.
  await new Promise((resolve) => setTimeout(resolve, BURST_WAIT_MS));
  const newer = await prisma.message.findFirst({
    where: { leadId: lead.id, createdAt: { gt: inboundMessage.createdAt }, type: { not: "SYSTEM" } },
    select: { id: true, direction: true },
  });
  if (newer) {
    await logEvent({ scope: "webhook", level: "info", message: "Chegou mensagem mais nova, resposta fica para ela", metadata: { leadId: lead.id } });
    return;
  }

  let replyText: string;
  try {
    const result = await processInboundTurn(lead, inboundMessage.id, mapped.aiBlocks);
    replyText = result.replyText;
  } catch (error) {
    // IA indisponível mesmo com repetição e modelo de reserva: NÃO manda "vou te encaminhar" nem transfere o lead.
    // A mensagem fica registrada e aparece como pendente ("IA responder agora" / "IA responder pendências").
    await logEvent({ scope: "ai", level: "error", message: `IA indisponível, mensagem deixada pendente: ${String(error)}`, metadata: { leadId: lead.id } });
    return;
  }

  await sendAndRecordReply(lead.id, lead.phone, replyText);
  await touchLeadOutbound(lead.id);

  // Depois de responder: garante a nota de qualificação no CRM (só se sobrar tempo e se ainda não foi avaliada há pouco).
  if (Date.now() - startedAt < 28_000) {
    try {
      const existing = await getQualification(lead.id);
      const stale = !existing || Date.now() - existing.updatedAt.getTime() > 10 * 60_000;
      if (stale) await qualifyFromConversation(lead);
    } catch (error) {
      await logEvent({ scope: "ai", level: "warn", message: `Qualificação automática não concluída: ${String(error).slice(0, 160)}`, metadata: { leadId: lead.id } });
    }
  }
}
