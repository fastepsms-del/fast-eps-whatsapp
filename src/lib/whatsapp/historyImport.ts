import type { MessageType } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { evolutionFindMessages } from "./evolutionClient";
import { describeForRecord, phoneFromKey, toInboundMessage, type EvolutionMessageData } from "./evolutionWebhook";

/* eslint-disable @typescript-eslint/no-explicit-any */

const MAX_PAGES_PER_CHAT = 5; // até 500 mensagens por conversa
const PAGE_SIZE = 100;

export interface ImportChatResult {
  skipped?: string;
  phone?: string;
  messages: number;
  createdLead: boolean;
}

/**
 * Traz o histórico de UMA conversa do Evolution para o painel. Idempotente (mensagens já
 * gravadas são ignoradas). Lead criado aqui recebe createdAt = data da 1ª mensagem, ficando
 * "anterior ao início da IA", então a IA nunca responde nem faz follow-up nele.
 */
export async function importChat(chat: any): Promise<ImportChatResult> {
  const remoteJid: string | undefined = chat?.remoteJid ?? chat?.id ?? chat?.jid;
  if (!remoteJid) return { skipped: "sem identificador", messages: 0, createdLead: false };
  if (remoteJid.endsWith("@g.us")) return { skipped: "grupo", messages: 0, createdLead: false };
  if (remoteJid.endsWith("@broadcast") || remoteJid.endsWith("@newsletter")) return { skipped: "canal/lista de transmissão", messages: 0, createdLead: false };

  const records: EvolutionMessageData[] = [];
  for (let page = 1; page <= MAX_PAGES_PER_CHAT; page += 1) {
    const pageRecords = (await evolutionFindMessages(remoteJid, page, PAGE_SIZE)) as EvolutionMessageData[];
    if (pageRecords.length === 0) break;
    records.push(...pageRecords);
    if (pageRecords.length < PAGE_SIZE) break;
  }

  // Contatos @lid não trazem o telefone no identificador da conversa; ele costuma vir nas próprias mensagens.
  let phone = phoneFromKey({ remoteJid, remoteJidAlt: chat?.remoteJidAlt });
  if (!phone) {
    for (const record of records) {
      phone = phoneFromKey({ remoteJid, remoteJidAlt: record.key?.remoteJidAlt });
      if (phone) break;
    }
  }
  if (!phone) return { skipped: records.length === 0 ? "conversa sem mensagens guardadas" : "contato sem telefone identificável (@lid)", messages: 0, createdLead: false };
  if (records.length === 0) return { skipped: "conversa sem mensagens guardadas", phone, messages: 0, createdLead: false };

  const profileName = typeof chat?.pushName === "string" ? chat.pushName : typeof chat?.name === "string" ? chat.name : undefined;
  return { phone, ...(await persistConversation(phone, profileName, records)) };
}

type HistoryRow = {
  direction: "INBOUND" | "OUTBOUND";
  type: MessageType;
  content: string | null;
  mediaId: string | null;
  mediaMimeType: string | null;
  whatsappMessageId: string;
  isAutomated: boolean;
  createdAt: Date;
};

// Só interessa o que é recente: por padrão, as mensagens dos últimos 3 dias (HISTORY_DAYS muda isso).
export const HISTORY_DAYS = Number(process.env.HISTORY_DAYS) > 0 ? Number(process.env.HISTORY_DAYS) : 3;

function toHistoryRows(phone: string, records: EvolutionMessageData[]): HistoryRow[] {
  const rows: HistoryRow[] = [];
  const oldestAllowed = Date.now() - HISTORY_DAYS * 24 * 60 * 60 * 1000;
  for (const record of records) {
    const inbound = toInboundMessage(record, phone);
    if (!inbound) continue;
    const seconds = Number(record.messageTimestamp);
    if (!Number.isFinite(seconds) || seconds <= 0) continue;
    if (seconds * 1000 < oldestAllowed) continue;
    const described = describeForRecord(inbound);
    const media = inbound.image ?? inbound.audio ?? inbound.video ?? inbound.document ?? inbound.sticker;
    rows.push({
      direction: record.key?.fromMe === true ? "OUTBOUND" : "INBOUND",
      type: described.type,
      content: described.content,
      mediaId: media ? inbound.id : null,
      mediaMimeType: media?.mime_type ?? null,
      whatsappMessageId: inbound.id,
      // Mensagem de histórico nunca é "resposta da IA": fica marcada como da equipe, e as automáticas do WhatsApp
      // Business ficam de fora do contexto da IA pelo próprio texto.
      isAutomated: false,
      createdAt: new Date(seconds * 1000),
    });
  }
  return rows;
}

/**
 * Grava no banco do painel as mensagens de UMA conversa (idempotente). Lead novo recebe createdAt = data da
 * 1ª mensagem (fica "anterior ao início da IA"); lead existente só ganha as mensagens que faltam.
 */
async function persistConversation(
  phone: string,
  profileName: string | undefined,
  records: EvolutionMessageData[],
): Promise<{ messages: number; createdLead: boolean }> {
  const rows = toHistoryRows(phone, records);
  if (rows.length === 0) return { messages: 0, createdLead: false };

  const first = rows.reduce((a, b) => (a.createdAt < b.createdAt ? a : b));
  const lastIn = rows.filter((r) => r.direction === "INBOUND").reduce<Date | null>((a, r) => (!a || r.createdAt > a ? r.createdAt : a), null);
  const lastOut = rows.filter((r) => r.direction === "OUTBOUND").reduce<Date | null>((a, r) => (!a || r.createdAt > a ? r.createdAt : a), null);

  let lead = await prisma.lead.findUnique({ where: { phone } });
  let createdLead = false;
  if (!lead) {
    lead = await prisma.lead.create({
      data: { phone, profileName, createdAt: first.createdAt, lastInboundAt: lastIn, lastOutboundAt: lastOut },
    });
    createdLead = true;
  }

  const result = await prisma.message.createMany({
    data: rows.map((r) => ({ ...r, leadId: lead!.id, status: "SENT" as const })),
    skipDuplicates: true,
  });
  return { messages: result.count, createdLead };
}

/** Histórico que o próprio Evolution empurra pelo webhook (evento messages.set) ao parear o aparelho. */
export async function saveHistoryBatch(records: EvolutionMessageData[]): Promise<{ messages: number; newLeads: number; conversations: number }> {
  const byPhone = new Map<string, { profileName?: string; records: EvolutionMessageData[] }>();
  for (const record of records) {
    const phone = phoneFromKey(record.key);
    if (!phone) continue;
    const entry = byPhone.get(phone) ?? { records: [] };
    if (!record.key?.fromMe && typeof record.pushName === "string") entry.profileName = record.pushName;
    entry.records.push(record);
    byPhone.set(phone, entry);
  }
  let messages = 0;
  let newLeads = 0;
  for (const [phone, entry] of byPhone) {
    const result = await persistConversation(phone, entry.profileName, entry.records);
    messages += result.messages;
    if (result.createdLead) newLeads += 1;
  }
  return { messages, newLeads, conversations: byPhone.size };
}
