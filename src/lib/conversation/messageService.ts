import { isAutomatedMessage } from "@/lib/whatsapp/automatedMessages";
import { prisma } from "@/lib/db/prisma";
import type { Lead, Message, MessageDirection, MessageIntent, MessageStatus, MessageType } from "@prisma/client";
import type { Content, Part } from "@google/genai";

const HISTORY_LIMIT = 24;

export interface RecordMessageInput {
    direction: MessageDirection;
    type?: MessageType;
    status?: MessageStatus;
    content?: string | null;
    mediaId?: string | null;
    mediaMimeType?: string | null;
    whatsappMessageId?: string | null;
    isFollowUp?: boolean;
    isAutomated?: boolean;
    intent?: MessageIntent | null;
}

export async function recordMessage(leadId: string, input: RecordMessageInput): Promise<Message> {
    return prisma.message.create({
          data: {
                  leadId,
                  direction: input.direction,
                  type: input.type ?? "TEXT",
                  status: input.status ?? (input.direction === "OUTBOUND" ? "SENT" : "DELIVERED"),
                  content: input.content ?? null,
                  mediaId: input.mediaId ?? null,
                  mediaMimeType: input.mediaMimeType ?? null,
                  whatsappMessageId: input.whatsappMessageId ?? null,
                  isFollowUp: input.isFollowUp ?? false,
                  isAutomated: input.isAutomated ?? true,
                  intent: input.intent ?? null,
          },
    });
}

/** Nota interna da equipe na conversa (ex: orçamento de teste). Nunca é enviada ao cliente nem vai para o histórico da IA. */
export async function recordInternalNote(leadId: string, text: string): Promise<Message> {
    return prisma.message.create({
          data: { leadId, direction: "OUTBOUND", type: "SYSTEM", status: "SENT", content: text.slice(0, 3000), isAutomated: true },
    });
}

export async function setMessageIntent(messageId: string, intent: MessageIntent): Promise<void> {
    await prisma.message.update({ where: { id: messageId }, data: { intent } });
}

export async function getRecentMessages(leadId: string, limit = HISTORY_LIMIT): Promise<Message[]> {
    const rows = await prisma.message.findMany({
          where: { leadId },
          orderBy: { createdAt: "desc" },
          take: limit,
    });
    return rows.reverse();
}

/**
 * Converte o histórico de mensagens do banco no formato `Content[]` da
 * Gemini API (role "user"/"model"). A última mensagem inbound pode ser
 * substituída por partes de conteúdo "ricas" (ex: imagem em base64 recém-
 * baixada), enquanto o restante do histórico usa apenas texto/placeholders
 * (não re-baixamos mídia antiga a cada turno por custo e latência).
 */
export function buildChatHistory(
    messages: Message[],
    overrides?: { messageId: string; parts: Part[] },
  ): Content[] {
    const chat: Content[] = [];

  for (const msg of messages) {
        if (msg.type === "SYSTEM") continue; // nota interna da equipe
        // Saudação/ausência automática do WhatsApp Business não é voz da IA nem da equipe: fora do histórico,
        // senão o modelo imita o estilo de mensagem automática.
        if (msg.direction === "OUTBOUND" && isAutomatedMessage(msg.content)) continue;
        const role = msg.direction === "INBOUND" ? "user" : "model";

      if (overrides && msg.id === overrides.messageId) {
              chat.push({ role, parts: overrides.parts });
              continue;
      }

      const text = messageToPlaceholderText(msg);
        // Mensagens consecutivas do mesmo papel são mescladas para manter a
      // alternância user/model exigida pela Gemini API.
      const last = chat[chat.length - 1];
        const lastTextPart = last?.parts?.[0];
        if (last && last.role === role && last.parts?.length === 1 && lastTextPart && "text" in lastTextPart) {
                lastTextPart.text = `${lastTextPart.text}\n${text}`;
        } else {
                chat.push({ role, parts: [{ text }] });
        }
  }

  // Garante que a conversa comece com uma mensagem "user" (exigência da API).
  while (chat.length > 0 && chat[0]?.role !== "user") {
        chat.shift();
  }

  // Se a equipe abriu a conversa (mensagem manual antes de o cliente escrever), a IA precisa saber o que
  // foi enviado para responder ao cliente com contexto. Mensagens automáticas do WhatsApp ficam de fora.
  const openingTexts: string[] = [];
  for (const msg of messages) {
        if (msg.direction === "INBOUND") break;
        if (msg.type === "SYSTEM") continue;
        if (!msg.isAutomated && msg.content) openingTexts.push(msg.content);
  }
  if (openingTexts.length > 0 && chat.length > 0) {
        const opening = openingTexts.join("\n").slice(0, 1500);
        chat.unshift({
              role: "user",
              parts: [{ text: `[CONTEXTO: a equipe da Fast EPS iniciou esta conversa enviando a mensagem abaixo. O cliente ainda não tinha escrito e agora está respondendo a ela. Continue a conversa a partir disso.]\n${opening}` }],
        });
  }

  return chat;
}

function messageToPlaceholderText(msg: Message): string {
    const text = (() => {
          switch (msg.type) {
            case "IMAGE":
                        return msg.content ? `[imagem enviada: ${msg.content}]` : "[imagem enviada pelo cliente]";
            case "DOCUMENT":
                        return msg.content ? `[documento/projeto enviado: ${msg.content}]` : "[documento/projeto enviado pelo cliente]";
            case "AUDIO":
                        return "[áudio enviado pelo cliente]";
            case "VIDEO":
                        return "[vídeo enviado pelo cliente]";
            case "LOCATION":
                        return "[localização enviada pelo cliente]";
            case "TEMPLATE":
                        return msg.content ?? "[mensagem de template enviada]";
            default:
                        return msg.content ?? "";
          }
    })();

  // Mensagens manuais (enviadas por um atendente humano pelo painel, não
  // geradas pela IA) são marcadas explicitamente no histórico — sem isso, a
  // IA não tem como distinguir a própria voz de uma intervenção humana real
  // e pode acabar respondendo por cima de quem já está atendendo.
  if (msg.direction === "OUTBOUND" && !msg.isAutomated) {
        return `[MENSAGEM ENVIADA MANUALMENTE POR UM ATENDENTE HUMANO, NÃO POR VOCÊ]: ${text}`;
  }
    return text;
}

export function leadDisplayName(lead: Lead): string {
    return lead.name ?? lead.profileName ?? lead.phone;
}
