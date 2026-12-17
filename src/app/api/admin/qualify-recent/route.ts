import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { qualifyFromConversation } from "@/lib/ai/aiEngine";
import { getQualifications } from "@/lib/qualification/qualificationStore";
import { getSessionFromRequest } from "@/lib/session";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Preenche a nota de qualificação (0 a 10) de quem conversou nas últimas horas e ainda não tem nota. Só lê a conversa: não manda nada ao cliente.
 *  ?hours=24 (padrão 24, máximo 168)  ·  ?force=1 refaz mesmo quem já tem nota  ·  cada acesso faz uns 3 leads; abra de novo para continuar.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = await getSessionFromRequest(request);
  if (session?.role !== "ADMIN") return NextResponse.json({ error: "Só administrador" }, { status: 403 });
  const params = request.nextUrl.searchParams;
  const hours = Math.min(168, Math.max(1, Number(params.get("hours")) || 24));
  const force = params.get("force") === "1";
  const since = new Date(Date.now() - hours * 3_600_000);

  const rows = await prisma.message.findMany({ where: { createdAt: { gte: since }, direction: "INBOUND", type: { not: "SYSTEM" } }, distinct: ["leadId"], select: { leadId: true } });
  const leads = await prisma.lead.findMany({ where: { id: { in: rows.map((r) => r.leadId) } }, orderBy: { updatedAt: "desc" } });
  const existing = await getQualifications(leads.map((l) => l.id));

  const started = Date.now();
  const report: Array<Record<string, unknown>> = [];
  let remaining = 0;
  for (const lead of leads) {
    const base = { lead: lead.id, nome: lead.name ?? lead.profileName ?? lead.phone };
    if (!force && existing.has(lead.id)) {
      report.push({ ...base, resultado: "já tinha nota", nota: existing.get(lead.id)?.score });
      continue;
    }
    if (Date.now() - started > 34_000) {
      remaining += 1;
      report.push({ ...base, resultado: "ficou para o próximo acesso" });
      continue;
    }
    try {
      await qualifyFromConversation(lead);
      report.push({ ...base, resultado: "qualificado" });
    } catch (error) {
      report.push({ ...base, resultado: `erro: ${String(error).slice(0, 140)}` });
    }
  }
  return NextResponse.json({ janelaHoras: hours, total: report.length, restantes: remaining, leads: report }, { headers: { "Cache-Control": "no-store" } });
}
