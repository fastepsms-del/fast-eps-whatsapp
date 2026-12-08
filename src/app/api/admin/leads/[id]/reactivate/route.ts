import { NextRequest, NextResponse } from "next/server";
import { reactivateAutomation } from "@/lib/leads/leadService";
import { answerPendingMessage } from "@/lib/leads/answerPending";
import { addAiOptIn } from "@/lib/aiSwitch";
import { logEvent } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: NextRequest, { params }: { params: { id: string } }): Promise<NextResponse> {
  await reactivateAutomation(params.id);
  await addAiOptIn(params.id);
  await logEvent({ scope: "admin", level: "info", message: `Automação reativada manualmente para o lead ${params.id}` });

  // Se o cliente estava sem resposta, a IA responde agora, sem esperar a próxima mensagem dele.
  const result = await answerPendingMessage(params.id).catch(() => "send_failed" as const);
  const url = new URL(`/admin/leads/${params.id}`, request.url);
  if (result === "answered") url.searchParams.set("notice", "ia_respondeu");
  else if (result === "ai_paused") url.searchParams.set("notice", "ia_pausada");
  else if (result === "send_failed") url.searchParams.set("notice", "falha_envio");
  else if (result === "ai_failed") url.searchParams.set("notice", "ia_indisponivel");
  return NextResponse.redirect(url, { status: 303 });
}
