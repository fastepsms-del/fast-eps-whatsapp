import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { recordInternalNote } from "@/lib/conversation/messageService";
import { getSessionFromRequest } from "@/lib/session";

export const runtime = "nodejs";

const RESULTS: Record<string, string> = {
  ATENDEU: "Atendeu",
  NAO_ATENDEU: "Não atendeu",
  CAIXA_POSTAL: "Caixa postal",
  RETORNAR: "Pediu para retornar",
  NUMERO_ERRADO: "Número errado",
};

/** Registra uma ligação feita pela equipe como nota interna na conversa (resultado + observação). */
export async function POST(request: NextRequest, { params }: { params: { id: string } }): Promise<NextResponse> {
  const lead = await prisma.lead.findUnique({ where: { id: params.id }, select: { id: true } });
  const back = new URL(`/admin/leads/${params.id}`, request.url);
  if (!lead) return NextResponse.redirect(new URL("/admin/leads", request.url), { status: 303 });
  const session = await getSessionFromRequest(request);
  const form = await request.formData();
  const result = RESULTS[String(form.get("result") ?? "")] ?? "Registrada";
  const note = String(form.get("note") ?? "").trim().slice(0, 800);
  await recordInternalNote(lead.id, `📞 Ligação registrada por ${session?.name ?? "equipe"}: ${result}${note ? `\n${note}` : ""}`);
  back.searchParams.set("notice", "ligacao_registrada");
  return NextResponse.redirect(back, { status: 303 });
}
