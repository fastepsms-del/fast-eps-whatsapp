import { NextRequest, NextResponse } from "next/server";
import { quoteConfig } from "@/lib/quote/quoteApi";
import { getSessionFromRequest } from "@/lib/session";

export const runtime = "nodejs";

/** Mostra o catálogo de modelos do sistema de orçamentos (GET /api/ia/catalogo), para conferir os códigos válidos. Só admin. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = await getSessionFromRequest(request);
  if (session?.role !== "ADMIN") return NextResponse.json({ error: "Só administrador" }, { status: 403 });
  const config = quoteConfig();
  if (!config) return NextResponse.json({ error: "Integração de orçamento não configurada" }, { status: 400 });
  try {
    const response = await fetch(`${config.baseUrl}/api/ia/catalogo`, { headers: { Authorization: `Bearer ${config.apiKey}` }, signal: AbortSignal.timeout(15_000) });
    const text = await response.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      // não é JSON
    }
    return NextResponse.json({ status: response.status, resposta: json ?? text.slice(0, 1500) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 502 });
  }
}
