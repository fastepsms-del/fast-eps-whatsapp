import { NextRequest, NextResponse } from "next/server";
import { addAiOptIn } from "@/lib/aiSwitch";
import { answerPendingMessage } from "@/lib/leads/answerPending";
import { logEvent } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 60;

/** "Responder agora": a IA responde a mensagem do cliente que ficou sem resposta, sem mexer no atendimento humano. */
export async function POST(request: NextRequest, { params }: { params: { id: string } }): Promise<NextResponse> {
  await addAiOptIn(params.id);
  const result = await answerPendingMessage(params.id, { force: true }).catch(() => "send_failed" as const);
  await logEvent({ scope: "admin", level: "info", message: `Responder agora (IA) no lead ${params.id}: ${result}` });
  const url = new URL(`/admin/leads/${params.id}`, request.url);
  const notice: Record<string, string> = {
    answered: "ia_respondeu_agora",
    ai_paused: "ia_pausada",
    send_failed: "falha_envio",
    handoff_active: "ia_em_atendimento_humano",
    nothing_pending: "nada_pendente",
    outside_window: "fora_da_janela",
    ai_failed: "ia_indisponivel",
  };
  url.searchParams.set("notice", notice[result] ?? "falha_envio");
  return NextResponse.redirect(url, { status: 303 });
}
