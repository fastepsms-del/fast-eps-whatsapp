import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { runQuoteFromConversation } from "@/lib/ai/aiEngine";
import { quoteConfig } from "@/lib/quote/quoteApi";
import { listQuoteRequests } from "@/lib/quote/quoteLog";
import { recordActivity } from "@/lib/activity/aiActivity";
import { getSessionFromRequest } from "@/lib/session";
import { logEvent } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 60;

const TIME_BUDGET_MS = 38_000;

/**
 * Lança no SISTEMA DE ORÇAMENTOS (o da chave de API) os pedidos de quem escreveu nas últimas horas e já passou as informações.
 * NÃO manda nada ao cliente: só cria o pedido lá e deixa uma nota interna com o link.
 *  ?hours=2        janela (padrão 2, máximo 6)
 *  ?dry=1          só lista quem seria processado e o que já foi lançado antes (não cria nada)
 *  ?modo=teste     lança marcado como [TESTE] no outro sistema
 * Quem já tem orçamento real lançado por aqui é pulado (sem duplicar). Se não couber tudo em um acesso, abra o link de novo.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = await getSessionFromRequest(request);
  if (session?.role !== "ADMIN") return NextResponse.json({ error: "Só administrador" }, { status: 403 });
  if (!quoteConfig()) return NextResponse.json({ error: "Integração de orçamento não configurada" }, { status: 400 });

  const params = request.nextUrl.searchParams;
  const hours = Math.min(6, Math.max(0.25, Number(params.get("hours")) || 2));
  const dry = params.get("dry") === "1";
  const test = params.get("modo") === "teste";
  const since = new Date(Date.now() - hours * 3_600_000);

  const rows = await prisma.message.findMany({
    where: { createdAt: { gte: since }, direction: "INBOUND", type: { not: "SYSTEM" } },
    distinct: ["leadId"],
    select: { leadId: true },
  });
  const leads = await prisma.lead.findMany({ where: { id: { in: rows.map((r) => r.leadId) } }, orderBy: { updatedAt: "desc" } });
  const history = await listQuoteRequests(500);

  const started = Date.now();
  const report: Array<Record<string, unknown>> = [];
  let pending = 0;

  for (const lead of leads) {
    const mine = history.filter((q) => q.leadId === lead.id);
    const realOk = mine.find((q) => q.ok && !q.test);
    const base = {
      lead: lead.id,
      nome: lead.name ?? lead.profileName ?? "(sem nome)",
      telefone: lead.phone,
      jaLancadoAntes: realOk ? { orcamento: realOk.apiId, link: realOk.url, em: realOk.createdAt.toISOString() } : null,
      tentativasAnteriores: mine.map((q) => ({ tipo: q.test ? "teste" : q.ok ? "enviado" : "falhou", orcamento: q.apiId, em: q.createdAt.toISOString(), erro: q.error })),
    };
    if (realOk && !test) {
      report.push({ ...base, resultado: "pulado: já tem orçamento real lançado (não duplica)" });
      continue;
    }
    if (dry) {
      report.push({ ...base, resultado: "seria processado" });
      continue;
    }
    if (Date.now() - started > TIME_BUDGET_MS) {
      pending += 1;
      report.push({ ...base, resultado: "ficou para o próximo acesso (tempo esgotado), abra o link de novo" });
      continue;
    }
    try {
      const { quoteSent } = await runQuoteFromConversation(lead, { test, skipReply: true });
      if (quoteSent) report.push({ ...base, resultado: test ? "lançado como TESTE no sistema de orçamentos" : "LANÇADO no sistema de orçamentos (veja o link na nota interna da conversa)" });
      else {
        await recordActivity({ leadId: lead.id, kind: "ORCAMENTO_FALTAM_DADOS", ok: false, title: "Lote: a IA não lançou o orçamento (faltam informações ou pedido complexo)", detail: "Veja a conversa; se for pedido complexo, a equipe monta." });
        report.push({ ...base, resultado: "NÃO lançado: faltam informações ou o pedido é complexo (instalação, muitos itens ou metragem grande)" });
      }
    } catch (error) {
      report.push({ ...base, resultado: `erro: ${String(error).slice(0, 160)}` });
    }
  }

  await logEvent({ scope: "admin", level: "info", message: `Lote de orçamentos (${hours}h, ${dry ? "simulação" : test ? "teste" : "real"}): ${report.length} lead(s)` });
  return NextResponse.json({ janelaHoras: hours, modo: dry ? "simulação" : test ? "teste" : "real", total: report.length, restantes: pending, leads: report }, { headers: { "Cache-Control": "no-store" } });
}
