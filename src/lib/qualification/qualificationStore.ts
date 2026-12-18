import { prisma } from "@/lib/db/prisma";

/** Qualificação do lead feita pela IA (nota de 0 a 10 e sinais). Tabela criada sozinha; SQL direto, sem mexer no schema. */
let ensured = false;

async function ensureTable(): Promise<void> {
  if (ensured) return;
  await prisma.$executeRawUnsafe(
    `CREATE TABLE IF NOT EXISTS lead_qualification (
      lead_id TEXT PRIMARY KEY,
      priority TEXT NOT NULL,
      score INTEGER NOT NULL,
      summary TEXT,
      deadline TEXT,
      stage TEXT,
      budget TEXT,
      decision TEXT,
      quotes TEXT,
      resume_date TEXT,
      next_action TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`,
  );
  // Resumo por cliente (aceitou ligação? por quê? período) — colunas novas, criadas sozinhas.
  await prisma.$executeRawUnsafe(`ALTER TABLE lead_qualification ADD COLUMN IF NOT EXISTS call_status TEXT`);
  await prisma.$executeRawUnsafe(`ALTER TABLE lead_qualification ADD COLUMN IF NOT EXISTS call_reason TEXT`);
  await prisma.$executeRawUnsafe(`ALTER TABLE lead_qualification ADD COLUMN IF NOT EXISTS call_period TEXT`);
  await prisma.$executeRawUnsafe(`ALTER TABLE lead_qualification ADD COLUMN IF NOT EXISTS short_summary TEXT`);
  ensured = true;
}

export const PRIORITY_VALUES = ["QUENTE", "MORNO", "PLANEJANDO", "PESQUISANDO"] as const;
export type Priority = (typeof PRIORITY_VALUES)[number];

export interface Qualification {
  leadId: string;
  priority: Priority;
  score: number;
  summary: string | null;
  deadline: string | null;
  stage: string | null;
  budget: string | null;
  decision: string | null;
  quotes: string | null;
  resumeDate: string | null;
  nextAction: string | null;
  /** SIM, NAO ou PENDENTE */
  callStatus: string | null;
  callReason: string | null;
  callPeriod: string | null;
  shortSummary: string | null;
  updatedAt: Date;
}

type Row = {
  lead_id: string; priority: Priority; score: number; summary: string | null; deadline: string | null; stage: string | null;
  budget: string | null; decision: string | null; quotes: string | null; resume_date: string | null; next_action: string | null; updated_at: Date;
  call_status: string | null; call_reason: string | null; call_period: string | null; short_summary: string | null;
};

const toQualification = (r: Row): Qualification => ({
  leadId: r.lead_id, priority: r.priority, score: r.score, summary: r.summary, deadline: r.deadline, stage: r.stage, budget: r.budget,
  decision: r.decision, quotes: r.quotes, resumeDate: r.resume_date, nextAction: r.next_action, updatedAt: r.updated_at,
  callStatus: r.call_status, callReason: r.call_reason, callPeriod: r.call_period, shortSummary: r.short_summary,
});

/** Grava (ou atualiza) a qualificação. Devolve a prioridade anterior, para saber se mudou. */
export async function saveQualification(input: Omit<Qualification, "updatedAt">): Promise<{ previous: Priority | null }> {
  await ensureTable();
  const before = await prisma.$queryRaw<Array<{ priority: Priority }>>`SELECT priority FROM lead_qualification WHERE lead_id = ${input.leadId}`;
  await prisma.$executeRaw`INSERT INTO lead_qualification (lead_id, priority, score, summary, deadline, stage, budget, decision, quotes, resume_date, next_action, call_status, call_reason, call_period, short_summary, updated_at)
    VALUES (${input.leadId}, ${input.priority}, ${input.score}, ${input.summary}, ${input.deadline}, ${input.stage}, ${input.budget}, ${input.decision}, ${input.quotes}, ${input.resumeDate}, ${input.nextAction}, ${input.callStatus}, ${input.callReason}, ${input.callPeriod}, ${input.shortSummary}, now())
    ON CONFLICT (lead_id) DO UPDATE SET priority = EXCLUDED.priority, score = EXCLUDED.score, summary = EXCLUDED.summary, deadline = EXCLUDED.deadline,
      stage = EXCLUDED.stage, budget = EXCLUDED.budget, decision = EXCLUDED.decision, quotes = EXCLUDED.quotes, resume_date = EXCLUDED.resume_date,
      next_action = EXCLUDED.next_action, call_status = COALESCE(EXCLUDED.call_status, lead_qualification.call_status),
      call_reason = COALESCE(EXCLUDED.call_reason, lead_qualification.call_reason), call_period = COALESCE(EXCLUDED.call_period, lead_qualification.call_period),
      short_summary = COALESCE(EXCLUDED.short_summary, lead_qualification.short_summary), updated_at = now()`;
  return { previous: before[0]?.priority ?? null };
}

export async function getQualification(leadId: string): Promise<Qualification | null> {
  try {
    await ensureTable();
    const rows = await prisma.$queryRaw<Row[]>`SELECT * FROM lead_qualification WHERE lead_id = ${leadId}`;
    return rows[0] ? toQualification(rows[0]) : null;
  } catch {
    return null;
  }
}

export async function getQualifications(leadIds: string[]): Promise<Map<string, Qualification>> {
  const map = new Map<string, Qualification>();
  if (leadIds.length === 0) return map;
  try {
    await ensureTable();
    const rows = await prisma.$queryRaw<Row[]>`SELECT * FROM lead_qualification WHERE lead_id = ANY(${leadIds})`;
    for (const r of rows) map.set(r.lead_id, toQualification(r));
  } catch {
    // sem qualificação: tudo bem
  }
  return map;
}

/** Prioridade da IA -> temperatura do CRM (que só tem Quente, Morno e Frio). */
export function temperatureFor(priority: Priority): "QUENTE" | "MORNO" | "FRIO" {
  return priority === "QUENTE" ? "QUENTE" : priority === "MORNO" ? "MORNO" : "FRIO";
}
