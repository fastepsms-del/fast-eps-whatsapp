import { NextRequest, NextResponse } from "next/server";
import { setQuoteSettings } from "@/lib/quote/quoteSettings";
import { getSessionFromRequest } from "@/lib/session";
import { logEvent } from "@/lib/logger";

export const runtime = "nodejs";

/** Liga/desliga "IA envia orçamentos" (auto) e o "Modo teste" (link só interno). Vem de formulário do painel. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const session = await getSessionFromRequest(request);
  if (session?.role !== "ADMIN") return NextResponse.redirect(new URL("/admin/orcamentos", request.url), { status: 303 });
  const form = await request.formData();
  const patch: { auto?: boolean; test?: boolean } = {};
  if (form.has("auto")) patch.auto = form.get("auto") === "1";
  if (form.has("test")) patch.test = form.get("test") === "1";
  const next = await setQuoteSettings(patch, session.username);
  await logEvent({ scope: "admin", level: "warn", message: `Orçamento pela IA: automático ${next.auto ? "LIGADO" : "desligado"}, modo teste ${next.test ? "LIGADO" : "desligado"}` });
  return NextResponse.redirect(new URL("/admin/orcamentos", request.url), { status: 303 });
}
