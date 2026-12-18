import { prisma } from "@/lib/db/prisma";
import { generateContentResilient } from "@/lib/ai/generate";
import { MAX_RESPONSE_TOKENS } from "@/lib/ai/geminiClient";
import { buildChatHistory, getRecentMessages, recordMessage } from "@/lib/conversation/messageService";
import { touchLeadOutbound } from "@/lib/leads/leadService";
import { sendTextMessage } from "@/lib/whatsapp/client";
import { recordActivity } from "@/lib/activity/aiActivity";
import { logEvent } from "@/lib/logger";
import { isCalmSendWindow } from "./sendWindow";

/**
 * Follow-ups AGENDADOS com data e texto (compromissos que a equipe assumiu com o cliente, ex.: "retorno na segunda").
 * Só saem se estiverem APROVADOS no painel e se o contexto ainda fizer sentido: se o cliente já escreveu (ou a equipe já falou)
 * depois do agendamento, a IA lê a conversa e pula quando o assunto já foi tratado, para nunca mandar mensagem "por cima".
 * Tabela criada sozinha; SQL direto.
 */
let ensured = false;

async function ensureTable(): Promise<void> {
  if (ensured) return;
  await prisma.$executeRawUnsafe(
    `CREATE TABLE IF NOT EXISTS scheduled_followups (
      id TEXT PRIMARY KEY,
      lead_id TEXT NOT NULL,
      message TEXT NOT NULL,
      send_at TIMESTAMPTZ NOT NULL,
      approved BOOLEAN NOT NULL DEFAULT false,
      status TEXT NOT NULL DEFAULT 'PENDING',
      reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      sent_at TIMESTAMPTZ
    )`,
  );
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS scheduled_followups_due_idx ON scheduled_followups (status, send_at)`);
  ensured = true;
}

export type ScheduledStatus = "PENDING" | "SENT" | "SKIPPED" | "CANCELED" | "FAILED";

export interface ScheduledFollowUp {
  id: string;
  leadId: string;
  message: string;
  sendAt: Date;
  approved: boolean;
  status: ScheduledStatus;
  reason: string | null;
  createdAt: Date;
  sentAt: Date | null;
  leadName: string | null;
  leadPhone: string | null;
}

type Row = {
  id: string; lead_id: string; message: string; send_at: Date; approved: boolean; status: ScheduledStatus; reason: string | null;
  created_at: Date; sent_at: Date | null; name: string | null; profile_name: string | null; phone: string | null;
};

const toItem = (r: Row): ScheduledFollowUp => ({
  id: r.id, leadId: r.lead_id, message: r.message, sendAt: r.send_at, approved: r.approved, status: r.status, reason: r.reason,
  createdAt: r.created_at, sentAt: r.sent_at, leadName: r.name ?? r.profile_name, leadPhone: r.phone,
});

export async function createScheduled(input: { leadId: string; message: string; sendAt: Date; approved?: boolean }): Promise<string> {
  await ensureTable();
  const id = `sf_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  await prisma.$executeRaw`INSERT INTO scheduled_followups (id, lead_id, message, send_at, approved) VALUES (${id}, ${input.leadId}, ${input.message}, ${input.sendAt}, ${input.approved ?? false})`;
  return id;
}

export async function listScheduled(): Promise<ScheduledFollowUp[]> {
  try {
    await ensureTable();
    const rows = await prisma.$queryRaw<Row[]>`SELECT s.*, l.name, l.profile_name, l.phone FROM scheduled_followups s LEFT JOIN leads l ON l.id = s.lead_id ORDER BY (s.status = 'PENDING') DESC, s.send_at ASC LIMIT 200`;
    return rows.map(toItem);
  } catch {
    return [];
  }
}

export async function updateScheduled(id: string, patch: { approved?: boolean; status?: ScheduledStatus; message?: string; sendAt?: Date; reason?: string | null }): Promise<void> {
  await ensureTable();
  if (patch.approved !== undefined) await prisma.$executeRaw`UPDATE scheduled_followups SET approved = ${patch.approved} WHERE id = ${id}`;
  if (patch.status !== undefined) await prisma.$executeRaw`UPDATE scheduled_followups SET status = ${patch.status}, reason = ${patch.reason ?? null} WHERE id = ${id}`;
  if (patch.message !== undefined) await prisma.$executeRaw`UPDATE scheduled_followups SET message = ${patch.message} WHERE id = ${id}`;
  if (patch.sendAt !== undefined) await prisma.$executeRaw`UPDATE scheduled_followups SET send_at = ${patch.sendAt} WHERE id = ${id}`;
}

/** A mensagem agendada ainda faz sentido? A IA lê a conversa depois do agendamento. Em dúvida ou falha, NÃO envia. */
async function stillMakesSense(leadId: string, message: string): Promise<{ send: boolean; why: string }> {
  const history = await getRecentMessages(leadId, 30);
  const contents = buildChatHistory(history);
  contents.push({
    role: "user",
    parts: [
      {
        text:
          `[INSTRUÇÃO INTERNA] Estava agendada esta mensagem de follow-up para o cliente: "${message}". Leia a conversa inteira, incluindo o que aconteceu depois do agendamento. ` +
          "Responda SOMENTE com ENVIAR ou PULAR, seguido de um motivo curto. Responda PULAR se o cliente já retomou o assunto, já respondeu o que a mensagem perguntaria, " +
          "se a equipe já conversou com ele nesse meio-tempo, se ele disse que não tem interesse ou se enviar agora ficaria estranho por cima da conversa. Responda ENVIAR se o compromisso continua em aberto.",
      },
    ],
  });
  try {
    const response = await generateContentResilient(
      { contents, config: { systemInstruction: "Você decide se um follow-up agendado ainda deve ser enviado. Responda só ENVIAR ou PULAR e um motivo curto.", maxOutputTokens: MAX_RESPONSE_TOKENS } },
      { requireText: true },
    );
    const text = (response.text ?? "").trim();
    return /^\s*enviar/i.test(text) ? { send: true, why: text.slice(0, 200) } : { send: false, why: text.slice(0, 200) || "IA sem resposta" };
  } catch (error) {
    return { send: false, why: `IA indisponível para conferir o contexto (${String(error).slice(0, 80)}); não enviado por segurança` };
  }
}

export interface ScheduledRunResult {
  checked: number;
  sent: number;
  skipped: number;
}

/** Envia os agendados vencidos e aprovados (rodado pelo cron diário e pelo botão "Enviar agora"). */
export async function runDueScheduledFollowUps(options: { onlyId?: string } = {}): Promise<ScheduledRunResult> {
  await ensureTable();
  // Rotina automática só envia em horário pacato (fora dele, os itens continuam agendados). O botão "Enviar agora" não tem essa trava.
  if (!options.onlyId && !isCalmSendWindow()) return { checked: 0, sent: 0, skipped: 0 };
  const due = options.onlyId
    ? await prisma.$queryRaw<Row[]>`SELECT s.*, l.name, l.profile_name, l.phone FROM scheduled_followups s LEFT JOIN leads l ON l.id = s.lead_id WHERE s.id = ${options.onlyId} AND s.status = 'PENDING'`
    : await prisma.$queryRaw<Row[]>`SELECT s.*, l.name, l.profile_name, l.phone FROM scheduled_followups s LEFT JOIN leads l ON l.id = s.lead_id WHERE s.status = 'PENDING' AND s.approved = true AND s.send_at <= now() ORDER BY s.send_at ASC LIMIT 20`;
  const result: ScheduledRunResult = { checked: due.length, sent: 0, skipped: 0 };

  for (const row of due) {
    const item = toItem(row);
    const lead = await prisma.lead.findUnique({ where: { id: item.leadId } });
    if (!lead) {
      await updateScheduled(item.id, { status: "SKIPPED", reason: "Lead não existe mais" });
      result.skipped += 1;
      continue;
    }
    // Houve conversa depois do agendamento? Então a IA confere o contexto antes de mandar qualquer coisa.
    const since = await prisma.message.findFirst({
      where: { leadId: lead.id, createdAt: { gt: item.createdAt }, type: { not: "SYSTEM" }, OR: [{ direction: "INBOUND" }, { direction: "OUTBOUND", isAutomated: false }] },
      select: { id: true },
    });
    if (since) {
      const verdict = await stillMakesSense(lead.id, item.message);
      if (!verdict.send) {
        await updateScheduled(item.id, { status: "SKIPPED", reason: `Contexto: ${verdict.why}` });
        await recordActivity({ leadId: lead.id, kind: "FOLLOWUP_AGENDADO", ok: true, title: "Follow-up agendado NÃO enviado (a conversa já andou)", detail: `${verdict.why}\nMensagem que seria enviada: ${item.message}` });
        result.skipped += 1;
        continue;
      }
    }
    const sent = await sendTextMessage(lead.phone, item.message);
    if (!sent.ok) {
      await updateScheduled(item.id, { status: "FAILED", reason: sent.errorMessage ?? "falha ao enviar" });
      await logEvent({ scope: "cron", level: "error", message: `Follow-up agendado ${item.id} falhou: ${sent.errorMessage}` });
      continue;
    }
    await recordMessage(lead.id, { direction: "OUTBOUND", type: "TEXT", content: item.message, whatsappMessageId: sent.whatsappMessageId ?? null, isFollowUp: true });
    await touchLeadOutbound(lead.id);
    // Se o cliente responder, a equipe é avisada (lead antigo que responde ao follow-up vai para atendimento humano).
    await prisma.lead.update({ where: { id: lead.id }, data: { lastFollowUpAt: new Date() } });
    await updateScheduled(item.id, { status: "SENT", reason: null });
    await prisma.$executeRaw`UPDATE scheduled_followups SET sent_at = now() WHERE id = ${item.id}`;
    await recordActivity({ leadId: lead.id, kind: "FOLLOWUP_AGENDADO", title: "Follow-up agendado enviado", detail: item.message });
    result.sent += 1;
  }
  return result;
}
