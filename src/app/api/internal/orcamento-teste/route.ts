import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { quoteConfig, requestQuote, type QuoteItemInput } from "@/lib/quote/quoteApi";
import type { Lead } from "@prisma/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * TEMPORÁRIA: roda um orçamento de teste na API de orçamentos (ambiente de teste), com cliente fictício, e devolve o que foi enviado
 * e o que a API respondeu. Protegida por segredo; deve ser removida depois da validação da integração.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const expected = process.env.ORCAMENTO_TEST_SECRET;
  const received = request.nextUrl.searchParams.get("secret") ?? "";
  const ok = expected && received.length === expected.length && timingSafeEqual(Buffer.from(received), Buffer.from(expected));
  if (!ok) return new NextResponse("Unauthorized", { status: 401 });

  if (!quoteConfig()) return NextResponse.json({ ok: false, erro: "Integração não configurada (URL, chave ou data de início)" });

  const itens: QuoteItemInput[] = [
    { largura_cm: 10, altura_cm: 15, metragem_linear: 20 },
    { largura_cm: 20, altura_cm: 30, metragem_linear: 15 },
    { modelo: "MD-101", metragem_linear: 10 },
  ];
  // Cliente fictício, só para o teste; não é gravado no painel do bot.
  const fakeLead = {
    id: `teste-${Date.now()}`,
    phone: "5567999990001",
    createdAt: new Date(),
    humanHandoff: false,
  } as unknown as Lead;

  const trace: NonNullable<Parameters<typeof requestQuote>[0]["trace"]> = [];
  const result = await requestQuote({
    lead: fakeLead,
    nome: "TESTE Integração IA (pode apagar)",
    cidade: "Campo Grande",
    endereco: "Rua de Teste, 100",
    itens,
    observacoes: "Pedido de teste da integração do bot. Total: 45 m lineares em 3 molduras.",
    idempotencyKey: `teste-${Date.now()}`,
    testMode: true,
    bypassEligibility: true,
    trace,
  });
  return NextResponse.json({ result, trace });
}
