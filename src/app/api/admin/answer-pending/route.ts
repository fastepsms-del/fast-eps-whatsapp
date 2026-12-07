import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { addAiOptIn } from "@/lib/aiSwitch";
import { answerPendingMessage } from "@/lib/leads/answerPending";
import { logEvent } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 60;

const PER_CLICK = 5; // poucos por vez: cada resposta leva alguns segundos e envios em rajada aumentam o risco de bloqueio
const MAX_AGE_DAYS = 30;

/**
 * Liga a IA para os leads cuja última mensagem foi do cliente e ficou sem resposta (inclusive contatos antigos,
 * importados do celular) e responde os mais recentes primeiro. Clique de novo para continuar a fila.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const since = new Date(Date.now() - MAX_AGE_DAYS * 24 * 60 * 60 * 1000);
  const candidates = await prisma.lead.findMany({
    where: { humanHandoff: false, lastInboundAt: { not: null, gte: since } },
    orderBy: { lastInboundAt: "desc" },
    select: { id: true, lastInboundAt: true, lastOutboundAt: true },
  });
  const pending = candidates.filter((lead) => !lead.lastOutboundAt || lead.lastInboundAt! > lead.lastOutboundAt);

  let processed = 0;
  let failed = 0;
  for (const lead of pending.slice(0, PER_CLICK)) {
    await addAiOptIn(lead.id);
    const result = await answerPendingMessage(lead.id).catch(() => "send_failed" as const);
    if (result === "ai_paused") break;
    if (result === "answered") processed += 1;
    else if (result === "send_failed") failed += 1;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }

  await logEvent({ scope: "admin", level: "info", message: `IA respondeu pendências: ${processed} respondidas, ${failed} falhas, ${Math.max(0, pending.length - PER_CLICK)} restantes` });
  const url = new URL("/admin/leads", request.url);
  url.searchParams.set("catchup", `${pending.length}|${processed}|${failed}|0|0`);
  return NextResponse.redirect(url, { status: 303 });
}
