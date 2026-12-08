import { prisma } from "@/lib/db/prisma";
import { isAiPaused } from "@/lib/aiSwitch";
import { generateOnDemandReply, processInboundTurn } from "@/lib/ai/aiEngine";
import { usesTemplates } from "@/lib/whatsapp/client";
import { sendAndRecordReply } from "@/lib/whatsapp/sendReply";
import { touchLeadOutbound } from "@/lib/leads/leadService";
import { logEvent } from "@/lib/logger";

const FREE_TEXT_WINDOW_HOURS = 24;

export type AnswerPendingResult = "answered" | "nothing_pending" | "ai_paused" | "handoff_active" | "outside_window" | "send_failed" | "ai_failed";

/**
 * Se a última coisa na conversa foi o cliente falando e ninguém respondeu, a IA responde agora.
 * Usado quando um administrador reativa o atendimento automático de um lead.
 */
export async function answerPendingMessage(leadId: string, options: { force?: boolean } = {}): Promise<AnswerPendingResult> {
  if (await isAiPaused()) return "ai_paused";

  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead) return "handoff_active";
  if (lead.humanHandoff && !options.force) return "handoff_active";

  const last = await prisma.message.findFirst({ where: { leadId }, orderBy: { createdAt: "desc" } });
  if (!last) return "nothing_pending";

  // Pedido manual ("IA responder de novo") com a última mensagem sendo nossa: a IA escolhe entre responder de novo
  // a última pergunta ou dar o próximo passo, conforme o contexto.
  if (last.direction !== "INBOUND") {
    if (!options.force) return "nothing_pending";
    if (usesTemplates()) {
      const lastInbound = await prisma.message.findFirst({ where: { leadId, direction: "INBOUND" }, orderBy: { createdAt: "desc" } });
      if (!lastInbound || (Date.now() - lastInbound.createdAt.getTime()) / 3_600_000 >= FREE_TEXT_WINDOW_HOURS) return "outside_window";
    }
    let generated: string;
    try {
      generated = await generateOnDemandReply(lead);
    } catch (error) {
      await logEvent({ scope: "ai", level: "error", message: `Falha ao gerar resposta manual do lead ${leadId}: ${String(error)}`, metadata: { leadId } });
      return "ai_failed";
    }
    const sent = await sendAndRecordReply(leadId, lead.phone, generated);
    await touchLeadOutbound(leadId);
    return sent.ok ? "answered" : "send_failed";
  }

  const hoursSince = (Date.now() - last.createdAt.getTime()) / (1000 * 60 * 60);
  if (usesTemplates() && hoursSince >= FREE_TEXT_WINDOW_HOURS) return "outside_window";

  // Foto, vídeo, áudio ou documento: aqui a IA não reabre o arquivo. Ela agradece, diz que a equipe vai olhar e só
  // pergunta algo se for realmente necessário para andar com o atendimento, sem fingir que viu ou ouviu.
  const typeLabels: Record<string, string> = { IMAGE: "uma foto", VIDEO: "um vídeo", AUDIO: "um áudio", DOCUMENT: "um documento/arquivo" };
  const mediaLabel = typeLabels[last.type];
  const caption = last.content?.trim();
  const text = mediaLabel
    ? `[O cliente enviou ${mediaLabel}${caption ? ` com a legenda: "${caption}"` : ""}, mas você NÃO consegue abrir esse arquivo agora. ` +
      `Não finja que viu ou ouviu o conteúdo. Responda com UMA mensagem curta e natural: confirme que recebeu, diga que a equipe vai ` +
      `analisar e, só se for realmente necessário para avançar (ex: faltam as medidas, o tipo de obra ou o que ele precisa), faça ` +
      `uma pergunta simples. Se não for necessário, não pergunte nada.]`
    : caption || `[o cliente enviou ${last.type.toLowerCase()}; responda com base na conversa]`;

  let replyText: string;
  try {
    replyText = (await processInboundTurn(lead, last.id, [{ text }])).replyText;
  } catch (error) {
    await logEvent({ scope: "ai", level: "error", message: `Falha ao responder pendência do lead ${leadId}: ${String(error)}`, metadata: { leadId } });
    return "ai_failed";
  }

  const sendResult = await sendAndRecordReply(leadId, lead.phone, replyText);
  await touchLeadOutbound(leadId);
  return sendResult.ok ? "answered" : "send_failed";
}
