import { NextRequest, NextResponse } from "next/server";
import { listQuoteRequests } from "@/lib/quote/quoteLog";
import { getSessionFromRequest } from "@/lib/session";

export const runtime = "nodejs";

/**
 * Compara orçamentos que a IA lançou: mostra, por id do orçamento (o "p=" do link), o que a IA enviou (cliente e itens), quando, se foi teste ou real, e o link.
 * Uso: /api/admin/quote-lookup?ids=ID1,ID2  (ou ?lead=NOME para listar os pedidos de um cliente). Só admin.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = await getSessionFromRequest(request);
  if (session?.role !== "ADMIN") return NextResponse.json({ error: "Só administrador" }, { status: 403 });
  const params = request.nextUrl.searchParams;
  const ids = (params.get("ids") ?? "").split(",").map((v) => v.trim()).filter(Boolean);
  const leadName = (params.get("lead") ?? "").trim().toLowerCase();
  const all = await listQuoteRequests(500);
  const picked = all.filter((q) => (ids.length ? ids.includes(q.apiId ?? "") : false) || (leadName ? (q.leadName ?? "").toLowerCase().includes(leadName) : false));
  const rows = picked
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((q) => ({
      orcamentoId: q.apiId,
      quando: q.createdAt.toISOString(),
      tipo: q.test ? "TESTE" : q.ok ? "REAL" : "FALHOU",
      cliente: q.leadName,
      telefone: q.leadPhone,
      oQueAIAEnviou: q.summary,
      link: q.url,
      erro: q.error,
    }));
  const missing = ids.filter((id) => !picked.some((q) => q.apiId === id));
  return NextResponse.json({ encontrados: rows.length, naoEncontradosPorAqui: missing, orcamentos: rows }, { headers: { "Cache-Control": "no-store" } });
}
