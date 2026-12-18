import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { runQuoteFromConversation } from "@/lib/ai/aiEngine";
import { quoteConfig } from "@/lib/quote/quoteApi";
import { sendAndRecordReply } from "@/lib/whatsapp/sendReply";
import { touchLeadOutbound } from "@/lib/leads/leadService";
import { logEvent } from "@/lib/logger";
import { recordInternalNote } from "@/lib/conversation/messageService";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Botão "Enviar orçamento": a IA lê a conversa, solicita o orçamento ao sistema e manda a proposta ao cliente. */
export async function POST(request: NextRequest, { params }: { params: { id: string } }): Promise<NextResponse> {
  const url = new URL(`/admin/leads/${params.id}`, request.url);
  const lead = await prisma.lead.findUnique({ where: { id: params.id } });
  if (!lead || !quoteConfig()) {
    url.searchParams.set("notice", "orcamento_indisponivel");
    return NextResponse.redirect(url, { status: 303 });
  }

  const form = await request.formData().catch(() => null);
  const mode = String(form?.get("mode") ?? "");
  try {
    const { replyText, quoteSent, test, diagnostics } = await runQuoteFromConversation(lead, mode === "test" ? { test: true } : mode === "real" ? { test: false } : {});
    if (test) {
      // Teste: nada vai para o cliente. O link e o resumo ficam numa nota interna na conversa.
      if (!quoteSent) {
        await recordInternalNote(
          lead.id,
          `🧪 TESTE: o orçamento NÃO foi gerado.\nO que aconteceu:\n${diagnostics.length ? diagnostics.map((d) => `• ${d}`).join("\n") : "• A IA não chamou o sistema de orçamentos (sem erro técnico registrado)."}\n\nO que a IA diria ao cliente:\n${replyText}`,
        );
      } else if (diagnostics.length) {
        await recordInternalNote(lead.id, `🧪 Relatório do teste:\n${diagnostics.map((d) => `• ${d}`).join("\n")}`);
      }
      url.searchParams.set("notice", quoteSent ? "orcamento_teste_ok" : "orcamento_teste_sem");
      return NextResponse.redirect(url, { status: 303 });
    }
    const sent = await sendAndRecordReply(lead.id, lead.phone, replyText);
    await touchLeadOutbound(lead.id);
    await logEvent({ scope: "admin", level: "info", message: `Botão Enviar orçamento no lead ${lead.id}: ${quoteSent ? "orçamento solicitado" : "sem orçamento (faltou dado ou pedido complexo)"}` });
    url.searchParams.set("notice", !sent.ok ? "falha_envio" : quoteSent ? "orcamento_enviado" : "orcamento_nao_enviado");
  } catch (error) {
    await logEvent({ scope: "admin", level: "error", message: `Falha no botão Enviar orçamento (lead ${lead.id}): ${String(error)}` });
    url.searchParams.set("notice", "ia_indisponivel");
  }
  return NextResponse.redirect(url, { status: 303 });
}
