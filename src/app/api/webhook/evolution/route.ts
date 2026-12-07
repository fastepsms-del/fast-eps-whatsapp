import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { logEvent } from "@/lib/logger";
import { findOrCreateLeadByPhone, applyHumanHandoff, touchLeadOutbound } from "@/lib/leads/leadService";
import { recordMessage } from "@/lib/conversation/messageService";
import { saveHistoryBatch } from "@/lib/whatsapp/historyImport";
import { handleInboundMessage, handleStatusUpdate } from "@/lib/whatsapp/inboundHandler";
import { isAutomatedMessage } from "@/lib/whatsapp/automatedMessages";
import {
  extractHistoryRecords,
  describeForRecord,
  mapEvolutionStatus,
  normalizeEvent,
  phoneFromKey,
  toInboundMessage,
  type EvolutionMessageData,
} from "@/lib/whatsapp/evolutionWebhook";

export const runtime = "nodejs";
export const maxDuration = 60;

const PHONE_HANDOFF_REASON = "Atendente respondeu direto pelo celular — atendimento humano assumiu a conversa.";

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function asArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Webhook do Evolution API. A URL cadastrada no Evolution deve conter
 * `?secret=<EVOLUTION_WEBHOOK_SECRET>`, já que o Evolution não assina as
 * requisições. Eventos tratados: messages.upsert (mensagem do cliente ou
 * enviada pelo celular), messages.update (status de entrega) e
 * connection.update (só registra no log).
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const expected = process.env.EVOLUTION_WEBHOOK_SECRET;
  const received = request.nextUrl.searchParams.get("secret") ?? "";
  if (!expected || !safeEqual(received, expected)) {
    await logEvent({ scope: "webhook", level: "warn", message: "Webhook do Evolution recusado: segredo ausente ou incorreto na URL" });
    return new NextResponse("Unauthorized", { status: 401 });
  }

  let payload: { event?: string; instance?: string; data?: unknown };
  try {
    payload = await request.json();
  } catch {
    return new NextResponse("Invalid JSON", { status: 400 });
  }

  const instance = process.env.EVOLUTION_INSTANCE;
  if (instance && payload.instance && payload.instance !== instance) {
    await logEvent({ scope: "webhook", level: "warn", message: `Webhook do Evolution ignorado: instância "${payload.instance}" diferente da configurada` });
    return NextResponse.json({ received: true, ignored: "other_instance" });
  }

  try {
    const event = normalizeEvent(payload.event);
    if (event === "messages.upsert") {
      for (const data of asArray(payload.data as EvolutionMessageData | EvolutionMessageData[])) {
        await handleUpsert(data);
      }
    } else if (event === "messages.update") {
      for (const data of asArray(payload.data as Record<string, unknown> | Record<string, unknown>[])) {
        const id = String(data.keyId ?? data.messageId ?? "");
        const status = mapEvolutionStatus(data.status);
        if (id && status) await handleStatusUpdate({ id, status });
      }
    } else if (event === "messages.set") {
      // Histórico que o WhatsApp entrega ao parear o aparelho: grava direto no banco do painel (o espelho do
      // WhatsApp fica aqui, mesmo que o Evolution se perca). Não aciona IA nem atendimento humano.
      const records = extractHistoryRecords(payload.data);
      const saved = await saveHistoryBatch(records);
      // Diagnóstico do formato recebido: quantas mensagens vieram e de que tipo de contato (telefone, @lid, grupo).
      const kinds: Record<string, number> = {};
      for (const record of records) {
        const jid = record.key?.remoteJid ?? "";
        const kind = jid.endsWith("@g.us") ? "grupo" : jid.endsWith("@lid") ? (record.key?.remoteJidAlt ? "lid com telefone" : "lid sem telefone") : jid.endsWith("@s.whatsapp.net") ? "telefone" : "outro";
        kinds[kind] = (kinds[kind] ?? 0) + 1;
      }
      const data = payload.data as Record<string, unknown> | unknown[] | null;
      await logEvent({
        scope: "webhook",
        level: "info",
        message: `Histórico do WhatsApp recebido: ${saved.messages} mensagens novas em ${saved.conversations} conversas (${saved.newLeads} contatos novos)`,
        metadata: { recebidas: records.length, porTipo: kinds, formato: Array.isArray(data) ? "array" : data ? Object.keys(data).slice(0, 8) : null },
      });
    } else if (event === "connection.update") {
      await logEvent({ scope: "whatsapp", level: "info", message: `Evolution: conexão atualizada`, metadata: { data: payload.data } });
    }
  } catch (error) {
    await logEvent({ scope: "webhook", level: "error", message: `Erro não tratado processando webhook do Evolution: ${String(error)}` });
  }

  return NextResponse.json({ received: true });
}

async function handleUpsert(data: EvolutionMessageData): Promise<void> {
  const key = data.key;
  if (!key?.id) {
    await logEvent({ scope: "webhook", level: "warn", message: "Evolution: evento de mensagem sem id, ignorado", metadata: { messageType: data.messageType } });
    return;
  }

  const phone = phoneFromKey(key);
  const jid = key.remoteJid ?? "";
  if (!phone) {
    // Grupos, status e canais são ignorados de propósito; o resto (ex.: @lid sem telefone) fica registrado.
    if (jid.endsWith("@lid")) {
      await logEvent({ scope: "webhook", level: "warn", message: "Evolution: mensagem de contato @lid sem telefone disponível, ignorada", metadata: { remoteJid: jid, fromMe: key.fromMe === true } });
    } else if (!jid.endsWith("@g.us") && !jid.endsWith("@broadcast") && !jid.endsWith("@newsletter")) {
      await logEvent({ scope: "webhook", level: "warn", message: "Evolution: mensagem sem telefone identificável, ignorada", metadata: { remoteJid: jid } });
    }
    return;
  }

  await logEvent({
    scope: "webhook",
    level: "info",
    message: `Evolution: ${key.fromMe ? "mensagem enviada pelo celular" : "mensagem recebida"} (tipo ${data.messageType ?? "?"}) de final ${phone.slice(-4)}`,
  });

  let inbound = toInboundMessage(data, phone);
  if (!inbound) {
    // Reações, protocolo, edições e afins não são mensagens do cliente. Qualquer outro tipo desconhecido do
    // cliente é registrado como "não suportado" para pelo menos aparecer no painel.
    const ignorable = /reaction|protocol|senderkey|messagecontext|pollupdate|edited|keepinchat|stub/i.test(`${data.messageType ?? ""} ${Object.keys(data.message ?? {}).join(" ")}`);
    await logEvent({ scope: "webhook", level: "info", message: `Evolution: mensagem de tipo não tratado (${data.messageType ?? "?"})${ignorable ? ", ignorada" : ", registrada como não suportada"}` });
    if (ignorable || key.fromMe) return;
    inbound = { id: key.id, from: phone, timestamp: String(data.messageTimestamp ?? ""), type: "unsupported" } as unknown as ReturnType<typeof toInboundMessage>;
    if (!inbound) return;
  }

  if (!key.fromMe) {
    await handleInboundMessage(inbound, data.pushName);
    return;
  }

  // Mensagens enviadas pelo bot ou pelo painel já são gravadas por quem enviou
  // (com o mesmo id). Espera um pouco para esse registro existir e só trata como
  // "atendente no celular" o que ainda não está no banco.
  await sleep(3000);
  if (await prisma.message.findUnique({ where: { whatsappMessageId: key.id } })) return;

  const lead = await findOrCreateLeadByPhone(phone);
  const { type, content } = describeForRecord(inbound);

  // Saudação/ausência automática do WhatsApp Business também chega como "enviada por mim". Não é gente:
  // identifica pelo texto ou por ter saído quase junto com a 1ª mensagem do cliente, e não aciona atendimento humano.
  const sentAtMs = Number(data.messageTimestamp) * 1000;
  const answeredInstantly =
    !lead.lastOutboundAt &&
    lead.lastInboundAt !== null &&
    Number.isFinite(sentAtMs) &&
    Math.abs(sentAtMs - lead.lastInboundAt.getTime()) < 10_000;
  if (isAutomatedMessage(content) || answeredInstantly) {
    await recordMessage(lead.id, { direction: "OUTBOUND", type, content, whatsappMessageId: key.id, isAutomated: true });
    return;
  }

  await recordMessage(lead.id, {
    direction: "OUTBOUND",
    type,
    content,
    whatsappMessageId: key.id,
    isAutomated: false,
  });
  await touchLeadOutbound(lead.id);
  // Se o cliente ainda nunca escreveu, a equipe só abriu a conversa (ex.: primeira mensagem enviada pelo celular).
  // Isso não é atendimento humano em andamento: quando o cliente responder, a IA continua a partir daí.
  const teamOpenedConversation = lead.lastInboundAt === null;
  if (!lead.humanHandoff && !teamOpenedConversation) {
    await applyHumanHandoff(lead.id, { category: "OUTRO", reason: PHONE_HANDOFF_REASON });
  }
}
