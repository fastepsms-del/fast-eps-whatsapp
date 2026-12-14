import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { recordInternalNote } from "@/lib/conversation/messageService";
import { SDR_NAME } from "@/lib/leads/leadService";
import { getSessionFromRequest } from "@/lib/session";
import { logEvent } from "@/lib/logger";
import { registerClientOnly } from "@/lib/quote/quoteApi";
import { recordActivity } from "@/lib/activity/aiActivity";

export const runtime = "nodejs";
export const maxDuration = 60;

const CLOSER = "Tony Wesley";
const MARK = "Cadastro lançado pelo bot (IA)";

/**
 * Cadastra no CRM quem falou com a gente num intervalo (padrão: última 1 hora): nome, SDR (Caio Victor),
 * closer (Tony Wesley) e uma nota "lançado pelo bot (IA)". Só admin. Aceita ?minutes=60 ou ?from=ISO&to=ISO.
 * Não mexe em quem já tem outro closer atribuído e não repete a nota se já foi lançado.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = await getSessionFromRequest(request);
  if (session?.role !== "ADMIN") return NextResponse.json({ error: "Só administrador" }, { status: 403 });

  const params = request.nextUrl.searchParams;
  const to = params.get("to") ? new Date(params.get("to") as string) : new Date();
  const minutes = Number(params.get("minutes")) > 0 ? Number(params.get("minutes")) : 60;
  const from = params.get("from") ? new Date(params.get("from") as string) : new Date(to.getTime() - minutes * 60_000);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return NextResponse.json({ error: "Datas inválidas" }, { status: 400 });

  const rows = await prisma.message.findMany({
    where: { createdAt: { gte: from, lte: to }, type: { not: "SYSTEM" } },
    distinct: ["leadId"],
    select: { leadId: true },
  });
  const leads = await prisma.lead.findMany({ where: { id: { in: rows.map((r) => r.leadId) } }, orderBy: { updatedAt: "desc" } });

  // ?sistema=1 também cadastra o cliente no sistema de orçamentos (a API de clientes). ?modo=teste marca como [TESTE].
  const toSystem = params.get("sistema") === "1";
  const testMode = params.get("modo") === "teste";
  const done: Array<Record<string, unknown>> = [];
  for (const lead of leads) {
    const name = lead.name?.trim() || lead.profileName?.trim() || null;
    const keepCloser = lead.assignedToName && lead.assignedToName !== CLOSER;
    const already = await prisma.message.findFirst({ where: { leadId: lead.id, type: "SYSTEM", content: { startsWith: `🤖 ${MARK}` } }, select: { id: true } });

    await prisma.lead.update({
      where: { id: lead.id },
      data: {
        ...(lead.name ? {} : name ? { name } : {}),
        ...(keepCloser ? {} : { assignedToName: CLOSER }),
        pipelineStage: lead.pipelineStage ?? "CLOSER",
      },
    });
    if (!already) {
      await recordInternalNote(
        lead.id,
        `🤖 ${MARK}\nNome: ${name ?? "não informado"} · Telefone: ${lead.phone}${lead.city ? ` · Cidade: ${lead.city}` : ""}\nSDR: ${SDR_NAME} · Closer: ${keepCloser ? lead.assignedToName : CLOSER}`,
      );
    }
    let sistema: Record<string, unknown> | undefined;
    if (toSystem) {
      if (!name) sistema = { ok: false, motivo: "sem nome, não cadastrado no sistema de orçamentos" };
      else {
        const result = await registerClientOnly({ lead, nome: name, cidade: lead.city ?? undefined, testMode });
        sistema = result.ok
          ? { ok: true, sistema: result.sistema, salvoComoNome: result.nome, telefone: result.telefone, clienteId: result.clienteId, jaExistia: result.criado === false }
          : { ok: false, motivo: result.message };
        await recordActivity({
          leadId: lead.id,
          kind: result.ok ? "CADASTRO" : "ORCAMENTO_ERRO",
          ok: result.ok,
          title: result.ok ? "Cliente cadastrado no sistema de orçamentos" : "ERRO ao cadastrar cliente no sistema de orçamentos",
          detail: result.ok ? `Sistema: ${result.sistema} · salvo como "${result.nome}" (${result.telefone}) · cliente ${result.clienteId}${result.criado === false ? " (já existia)" : ""}` : result.message,
        });
      }
    }
    done.push({ lead: lead.id, nome: name ?? "(sem nome)", telefone: lead.phone, closer: keepCloser ? `${lead.assignedToName} (mantido)` : CLOSER, notaNova: !already, ...(sistema ? { sistemaDeOrcamentos: sistema } : {}) });
  }

  await logEvent({ scope: "admin", level: "info", message: `Cadastro em lote pelo bot: ${done.length} lead(s) entre ${from.toISOString()} e ${to.toISOString()}` });
  return NextResponse.json({ janela: { de: from.toISOString(), ate: to.toISOString() }, total: done.length, leads: done }, { headers: { "Cache-Control": "no-store" } });
}
