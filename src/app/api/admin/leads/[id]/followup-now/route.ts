import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { generateFollowUpText } from "@/lib/ai/aiEngine";
import { sendTextMessage } from "@/lib/whatsapp/client";
import { recordMessage } from "@/lib/conversation/messageService";
import { touchLeadOutbound } from "@/lib/leads/leadService";
import { recordActivity } from "@/lib/activity/aiActivity";
import { logEvent } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Botão "IA fazer follow-up de orçamento": a IA lê a conversa e escreve o follow-up certo para este lead agora, sem esperar a rotina
 * (serve para testar ou para refazer quando a rotina não mandou). Se ela achar que não vale insistir (cliente já fechou, recusou etc.), avisa e não envia.
 */
export async function POST(request: NextRequest, { params }: { params: { id: string } }): Promise<NextResponse> {
  const url = new URL(`/admin/leads/${params.id}`, request.url);
  const lead = await prisma.lead.findUnique({ where: { id: params.id } });
  if (!lead) return NextResponse.redirect(new URL("/admin/leads", request.url), { status: 303 });
  try {
    const text = await generateFollowUpText(lead, { focus: "orcamento" });
    if (!text) {
      url.searchParams.set("notice", "followup_nao_vale");
      return NextResponse.redirect(url, { status: 303 });
    }
    const sent = await sendTextMessage(lead.phone, text);
    if (!sent.ok) {
      url.searchParams.set("notice", "falha_envio");
      url.searchParams.set("detail", sent.errorMessage ?? "");
      return NextResponse.redirect(url, { status: 303 });
    }
    await recordMessage(lead.id, { direction: "OUTBOUND", type: "TEXT", content: text, whatsappMessageId: sent.whatsappMessageId ?? null, isFollowUp: true });
    await touchLeadOutbound(lead.id);
    await prisma.lead.update({ where: { id: lead.id }, data: { lastFollowUpAt: new Date(), followUpCount: { increment: 1 } } });
    await recordActivity({ leadId: lead.id, kind: "FOLLOWUP_AGENDADO", title: "Follow-up de orçamento enviado pela IA (botão)", detail: text });
    url.searchParams.set("notice", "followup_enviado");
  } catch (error) {
    await logEvent({ scope: "admin", level: "error", message: `Botão follow-up (lead ${lead.id}): ${String(error)}` });
    url.searchParams.set("notice", "ia_indisponivel");
  }
  return NextResponse.redirect(url, { status: 303 });
}
