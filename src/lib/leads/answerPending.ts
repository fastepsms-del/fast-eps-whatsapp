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

  const text = last.content?.trim() || `[o cliente enviou ${last.type.toLowerCase()} sem texto; responda com base na conversa]`;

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
