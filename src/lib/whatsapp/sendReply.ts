import { sendTextMessage } from "./client";
import { splitReply } from "./splitReply";
import { recordMessage } from "@/lib/conversation/messageService";

/**
 * Envia a resposta da IA, repartida em até 3 mensagens quando é longa, e grava CADA mensagem no histórico
 * (o id de cada uma precisa estar no banco para o sistema não confundir com resposta de atendente no celular).
 */
export async function sendAndRecordReply(leadId: string, phone: string, text: string): Promise<{ ok: boolean; sent: number }> {
  const parts = splitReply(text);
  let sent = 0;
  let allOk = true;
  for (const part of parts) {
    const result = await sendTextMessage(phone, part);
    await recordMessage(leadId, {
      direction: "OUTBOUND",
      type: "TEXT",
      content: part,
      whatsappMessageId: result.whatsappMessageId ?? null,
      status: result.ok ? "SENT" : "FAILED",
    });
    if (result.ok) sent += 1;
    else {
      allOk = false;
      break; // não manda a continuação se a primeira parte falhou
    }
  }
  return { ok: allOk, sent };
}
