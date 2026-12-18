import { prisma } from "@/lib/db/prisma";

/**
 * "O que a IA fez": linha do tempo em linguagem simples (não é o log de erros). Tabela criada sozinha, acesso por SQL direto.
 */
let ensured = false;

async function ensureTable(): Promise<void> {
  if (ensured) return;
  await prisma.$executeRawUnsafe(
    `CREATE TABLE IF NOT EXISTS ai_activity (
      id TEXT PRIMARY KEY,
      lead_id TEXT,
      kind TEXT NOT NULL,
      ok BOOLEAN NOT NULL DEFAULT true,
      title TEXT NOT NULL,
      detail TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`,
  );
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS ai_activity_created_idx ON ai_activity (created_at DESC)`);
  ensured = true;
}

export type ActivityKind =
  | "ORCAMENTO_SOLICITADO" // pedido lançado no sistema de orçamentos
  | "ORCAMENTO_TESTE" // idem, em modo teste (link interno)
  | "ORCAMENTO_ERRO" // o sistema recusou ou deu erro
  | "ORCAMENTO_FALTAM_DADOS" // a IA precisa perguntar algo ao cliente
  | "ORCAMENTO_COMPLEXO" // pedido complexo: vai para a equipe
  | "TRANSFERIDO" // passou para a equipe
  | "FOLLOWUP_AGENDADO" // follow-up agendado enviado ou pulado
  | "QUALIFICACAO" // nota de qualificação mudou
  | "CADASTRO"; // cadastro em lote

export async function recordActivity(entry: { leadId?: string | null; kind: ActivityKind; ok?: boolean; title: string; detail?: string | null }): Promise<void> {
  try {
    await ensureTable();
    const id = `a_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    await prisma.$executeRaw`INSERT INTO ai_activity (id, lead_id, kind, ok, title, detail)
      VALUES (${id}, ${entry.leadId ?? null}, ${entry.kind}, ${entry.ok ?? true}, ${entry.title.slice(0, 300)}, ${entry.detail?.slice(0, 1500) ?? null})`;
  } catch {
    // Nunca derruba o atendimento.
  }
}

export interface ActivityRow {
  id: string;
  leadId: string | null;
  kind: ActivityKind;
  ok: boolean;
  title: string;
  detail: string | null;
  createdAt: Date;
  leadName: string | null;
  leadPhone: string | null;
}

export async function listActivity(limit = 100, kind?: string): Promise<ActivityRow[]> {
  try {
    await ensureTable();
    type Row = { id: string; lead_id: string | null; kind: ActivityKind; ok: boolean; title: string; detail: string | null; created_at: Date; name: string | null; profile_name: string | null; phone: string | null };
    const rows = kind
      ? await prisma.$queryRaw<Row[]>`SELECT a.*, l.name, l.profile_name, l.phone FROM ai_activity a LEFT JOIN leads l ON l.id = a.lead_id WHERE a.kind = ${kind} ORDER BY a.created_at DESC LIMIT ${limit}`
      : await prisma.$queryRaw<Row[]>`SELECT a.*, l.name, l.profile_name, l.phone FROM ai_activity a LEFT JOIN leads l ON l.id = a.lead_id ORDER BY a.created_at DESC LIMIT ${limit}`;
    return rows.map((r) => ({ id: r.id, leadId: r.lead_id, kind: r.kind, ok: r.ok, title: r.title, detail: r.detail, createdAt: r.created_at, leadName: r.name ?? r.profile_name, leadPhone: r.phone }));
  } catch {
    return [];
  }
}

/** Já existe uma ação OK deste tipo para o lead cujo título começa com o texto dado? (evita repetir lançamentos) */
export async function hasActivity(leadId: string, kind: ActivityKind, titlePrefix: string): Promise<boolean> {
  try {
    await ensureTable();
    const rows = await prisma.$queryRaw<Array<{ n: bigint }>>`SELECT COUNT(*) AS n FROM ai_activity WHERE lead_id = ${leadId} AND kind = ${kind} AND ok = true AND title LIKE ${titlePrefix + "%"}`;
    return Number(rows[0]?.n ?? 0) > 0;
  } catch {
    return false;
  }
}
