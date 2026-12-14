import { prisma } from "@/lib/db/prisma";

/**
 * Registro dos pedidos de orçamento feitos pela IA (para os números do painel). Tabela criada sozinha na primeira
 * vez (sem migração manual) e acessada por SQL direto, para não mexer no schema do Prisma.
 */
let ensured = false;

async function ensureTable(): Promise<void> {
  if (ensured) return;
  await prisma.$executeRawUnsafe(
    `CREATE TABLE IF NOT EXISTS quote_requests (
      id TEXT PRIMARY KEY,
      lead_id TEXT NOT NULL,
      test BOOLEAN NOT NULL DEFAULT false,
      ok BOOLEAN NOT NULL DEFAULT false,
      api_id TEXT,
      url TEXT,
      summary TEXT,
      error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`,
  );
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS quote_requests_lead_idx ON quote_requests (lead_id, created_at)`);
  ensured = true;
}

export interface QuoteLogEntry {
  leadId: string;
  test: boolean;
  ok: boolean;
  apiId?: string | null;
  url?: string | null;
  summary?: string | null;
  error?: string | null;
}

export async function recordQuoteRequest(entry: QuoteLogEntry): Promise<void> {
  try {
    await ensureTable();
    const id = `q_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    await prisma.$executeRaw`INSERT INTO quote_requests (id, lead_id, test, ok, api_id, url, summary, error)
      VALUES (${id}, ${entry.leadId}, ${entry.test}, ${entry.ok}, ${entry.apiId ?? null}, ${entry.url ?? null}, ${entry.summary ?? null}, ${entry.error ?? null})`;
  } catch {
    // Contabilidade nunca pode derrubar o atendimento.
  }
}

export interface QuoteRow {
  id: string;
  leadId: string;
  test: boolean;
  ok: boolean;
  apiId: string | null;
  url: string | null;
  summary: string | null;
  error: string | null;
  createdAt: Date;
  leadName: string | null;
  leadPhone: string | null;
}

export async function listQuoteRequests(limit = 100): Promise<QuoteRow[]> {
  try {
    await ensureTable();
    const rows = await prisma.$queryRaw<
      Array<{ id: string; lead_id: string; test: boolean; ok: boolean; api_id: string | null; url: string | null; summary: string | null; error: string | null; created_at: Date; name: string | null; profile_name: string | null; phone: string | null }>
    >`SELECT q.*, l.name, l.profile_name, l.phone FROM quote_requests q LEFT JOIN leads l ON l.id = q.lead_id ORDER BY q.created_at DESC LIMIT ${limit}`;
    return rows.map((r) => ({
      id: r.id,
      leadId: r.lead_id,
      test: r.test,
      ok: r.ok,
      apiId: r.api_id,
      url: r.url,
      summary: r.summary,
      error: r.error,
      createdAt: r.created_at,
      leadName: r.name ?? r.profile_name,
      leadPhone: r.phone,
    }));
  } catch {
    return [];
  }
}

export interface QuoteStats {
  requests: number;
  generated: number;
  tests: number;
  failed: number;
  people: number;
}

export async function getQuoteStats(): Promise<QuoteStats> {
  try {
    await ensureTable();
    const rows = await prisma.$queryRaw<Array<{ requests: bigint; generated: bigint; tests: bigint; failed: bigint; people: bigint }>>`
      SELECT COUNT(*) AS requests,
             COUNT(*) FILTER (WHERE ok AND NOT test) AS generated,
             COUNT(*) FILTER (WHERE test) AS tests,
             COUNT(*) FILTER (WHERE NOT ok) AS failed,
             COUNT(DISTINCT lead_id) AS people
      FROM quote_requests`;
    const r = rows[0];
    return { requests: Number(r?.requests ?? 0), generated: Number(r?.generated ?? 0), tests: Number(r?.tests ?? 0), failed: Number(r?.failed ?? 0), people: Number(r?.people ?? 0) };
  } catch {
    return { requests: 0, generated: 0, tests: 0, failed: 0, people: 0 };
  }
}

export async function listQuotesForLead(leadId: string): Promise<QuoteRow[]> {
  const all = await listQuoteRequests(300);
  return all.filter((q) => q.leadId === leadId).slice(0, 10);
}
