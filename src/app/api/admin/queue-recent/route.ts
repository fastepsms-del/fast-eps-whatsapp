import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { summarizeForQueue } from "@/lib/ai/aiEngine";
import { quoteConfig, submitToQueue } from "@/lib/quote/quoteApi";
import { hasActivity, recordActivity } from "@/lib/activity/aiActivity";
import { recordInternalNote } from "@/lib/conversation/messageService";
import { SDR_NAME } from "@/lib/leads/leadService";
import { getSessionFromRequest } from "@/lib/session";
import { logEvent } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 60;

const CLOSER = "Tony Wesley";
const TITLE = "Cliente colocado na fila de orçamentos";
const TIME_BUDGET_MS = 36_000;

/**
 * Coloca na FILA de orçamentos do outro sistema (o da chave de API) quem escreveu na última hora: cadastro do cliente + resumo da conversa
 * (o que pediu, medidas escritas ou "enviou projeto/PDF", cidade). NÃO calcula orçamento e NÃO manda nada ao cliente.
 *  ?minutes=60   janela (padrão 60; ou ?from=ISO&to=ISO)
 *  ?dry=1        só lista quem seria cadastrado
 *  ?modo=teste   marca como [TESTE] no outro sistema
 * Quem já foi colocado na fila por aqui é pulado (sem duplicar). Se não couber tudo em um acesso, abra o link de novo.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = await getSessionFromRequest(request);
  if (session?.role !== "ADMIN") return NextResponse.json({ error: "Só administrador" }, { status: 403 });
  if (!quoteConfig()) return NextResponse.json({ error: "Integração de orçamento não configurada" }, { status: 400 });

  const params = request.nextUrl.searchParams;
  const to = params.get("to") ? new Date(params.get("to") as string) : new Date();
  const minutes = Number(params.get("minutes")) > 0 ? Number(params.get("minutes")) : 60;
  const from = params.get("from") ? new Date(params.get("from") as string) : new Date(to.getTime() - minutes * 60_000);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return NextResponse.json({ error: "Datas inválidas" }, { status: 400 });
  const dry = params.get("dry") === "1";
  const testMode = params.get("modo") === "teste";

  const rows = await prisma.message.findMany({
    where: { createdAt: { gte: from, lte: to }, direction: "INBOUND", type: { not: "SYSTEM" } },
    distinct: ["leadId"],
    select: { leadId: true },
  });
  const leads = await prisma.lead.findMany({ where: { id: { in: rows.map((r) => r.leadId) } }, orderBy: { updatedAt: "desc" } });

  const started = Date.now();
  const report: Array<Record<string, unknown>> = [];
  let pending = 0;

  for (const lead of leads) {
    const nomeAtual = lead.name?.trim() || lead.profileName?.trim() || null;
    const base = { lead: lead.id, telefone: lead.phone, nomeNoCRM: nomeAtual ?? "(sem nome)" };
    if (!testMode && (await hasActivity(lead.id, "CADASTRO", TITLE))) {
      report.push({ ...base, resultado: "pulado: já foi colocado na fila (não duplica)" });
      continue;
    }
    if (dry) {
      report.push({ ...base, resultado: "seria colocado na fila" });
      continue;
    }
    if (Date.now() - started > TIME_BUDGET_MS) {
      pending += 1;
      report.push({ ...base, resultado: "ficou para o próximo acesso (tempo esgotado): abra o link de novo" });
      continue;
    }
    try {
      const summary = await summarizeForQueue(lead);
      const nome = nomeAtual ?? summary.nome ?? `Cliente WhatsApp (final ${lead.phone.slice(-4)})`;
      const cidade = lead.city ?? summary.cidade ?? undefined;
      const result = await submitToQueue({ lead, nome, cidade, resumo: summary.resumo, testMode });
      if (!result.ok) {
        await recordActivity({ leadId: lead.id, kind: "ORCAMENTO_ERRO", ok: false, title: "ERRO ao colocar cliente na fila de orçamentos", detail: result.message });
        report.push({ ...base, resultado: `ERRO: ${result.message}` });
        continue;
      }
      const keepCloser = lead.assignedToName && lead.assignedToName !== CLOSER;
      await prisma.lead.update({
        where: { id: lead.id },
        data: { ...(lead.name ? {} : { name: nome }), ...(!lead.city && cidade ? { city: cidade } : {}), ...(keepCloser ? {} : { assignedToName: CLOSER }), pipelineStage: lead.pipelineStage ?? "CLOSER" },
      });
      const destino = result.via === "solicitacao" ? "solicitação com resumo" : "cadastro de cliente (o sistema ainda não tem rota de solicitações: o resumo ficou só aqui)";
      await recordInternalNote(
        lead.id,
        `🤖 ${TITLE} (${result.sistema})\nSalvo como: ${result.nome} · ${result.telefone}${cidade ? ` · ${cidade}` : ""}\nTipo: ${destino}${result.clienteId ? ` · cliente ${result.clienteId}` : ""}${result.criado === false ? " (já existia)" : ""}\nSDR: ${SDR_NAME} · Closer: ${keepCloser ? lead.assignedToName : CLOSER}\n\nResumo enviado à equipe:\n${summary.resumo}`,
      );
      await recordActivity({
        leadId: lead.id,
        kind: "CADASTRO",
        title: `${TITLE}${testMode ? " (teste)" : ""}`,
        detail: `Sistema: ${result.sistema} · salvo como "${result.nome}" (${result.telefone})${cidade ? ` · ${cidade}` : ""} · ${destino}${result.clienteId ? ` · cliente ${result.clienteId}` : ""}${result.criado === false ? " · já existia" : ""}\n${summary.resumo}`,
      });
      report.push({
        ...base,
        resultado: "COLOCADO NA FILA",
        sistema: result.sistema,
        salvoComoNome: result.nome,
        cidade: cidade ?? null,
        tipo: result.via,
        clienteId: result.clienteId,
        solicitacaoId: result.id,
        jaExistiaNoSistema: result.criado === false,
        resumoEnviadoAoSistema: result.resumoEnviado,
        resumo: summary.resumo,
      });
    } catch (error) {
      report.push({ ...base, resultado: `erro: ${String(error).slice(0, 160)}` });
    }
  }

  await logEvent({ scope: "admin", level: "info", message: `Fila de orçamentos (${dry ? "simulação" : testMode ? "teste" : "real"}): ${report.length} lead(s)` });
  return NextResponse.json({ janela: { de: from.toISOString(), ate: to.toISOString() }, modo: dry ? "simulação" : testMode ? "teste" : "real", total: report.length, restantes: pending, leads: report }, { headers: { "Cache-Control": "no-store" } });
}
