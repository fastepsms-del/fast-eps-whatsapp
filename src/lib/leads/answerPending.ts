import { prisma } from "@/lib/db/prisma";
import { isAiPaused } from "@/lib/aiSwitch";
import { processInboundTurn, buildUnavailableFallback } from "@/lib/ai/aiEngine";
import { recordMessage } from "@/lib/conversation/messageService";
import { sendTextMessage, usesTemplates } from "@/lib/whatsapp/client";
import { touchLeadOutbound } from "@/lib/leads/leadService";
import { logEvent } from "@/lib/logger";

const FREE_TEXT_WINDOW_HOURS = 24;

export type AnswerPendingResult = "answered" | "nothing_pending" | "ai_paused" | "handoff_active" | "outside_window" | "send_failed";

/**
 * Se a última coisa na conversa foi o cliente falando e ninguém respondeu, a IA responde agora.
 * Usado quando um administrador reativa o atendimento automático de um lead.
 */
export async function answerPendingMessage(leadId: string): Promise<AnswerPendingResult> {
  if (await isAiPaused()) return "ai_paused";

  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead || lead.humanHandoff) return "handoff_active";

  const last = await prisma.message.findFirst({ where: { leadId }, orderBy: { createdAt: "desc" } });
  if (!last || last.direction !== "INBOUND") return "nothing_pending";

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
    replyText = await buildUnavailableFallback(leadId);
  }

  const sendResult = await sendTextMessage(lead.phone, replyText);
  await recordMessage(leadId, {
    direction: "OUTBOUND",
    type: "TEXT",
    content: replyText,
    whatsappMessageId: sendResult.whatsappMessageId ?? null,
    status: sendResult.ok ? "SENT" : "FAILED",
  });
  await touchLeadOutbound(leadId);
  return sendResult.ok ? "answered" : "send_failed";
}
