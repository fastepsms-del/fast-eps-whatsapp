import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { createScheduled, listScheduled, runDueScheduledFollowUps, updateScheduled } from "@/lib/followup/scheduled";
import { getSessionFromRequest } from "@/lib/session";
import { findOrCreateLeadByPhone } from "@/lib/leads/leadService";
import { logEvent } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Campo Grande não tem horário de verão: UTC-4 o ano todo. */
function parseLocal(value: string): Date | null {
  const d = new Date(`${value}${value.length === 16 ? ":00" : ""}-04:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

const SEED: Array<{ name: string; query: string; phone?: string; sendAt: string; message: string }> = [
  {
    name: "Wilson Braga",
    query: "Wilson Braga",
    sendAt: "2026-12-21T07:30",
    message: "Oi, Wilson, tudo bem? Aqui é da Fast EPS 👋 Passando pra retomar nossa conversa sobre a moldura decorativa do hospital. Você conseguiu avaliar, ou quer ajustar algo no projeto?",
  },
  {
    name: "Acrísio",
    query: "Acr",
    sendAt: "2026-12-21T07:30",
    message: "Oi, Acrísio, tudo bem? Aqui é da Fast EPS. Combinamos de conversar hoje sobre o orçamento. Você conseguiu analisar? Ficou alguma dúvida sobre valores, prazo ou entrega?",
  },
  {
    name: "Alex",
    query: "Alex",
    sendAt: "2027-01-04T07:30",
    message: "Oi, Alex, tudo bem? Aqui é da Fast EPS 👋 Combinamos de retomar nossa conversa depois da sua viagem. Você já voltou? Podemos seguir com o projeto?",
  },
  {
    // Flávia: viajando, volta por volta do dia 10/01 (domingo): vai para segunda, 11/01. Se o lead não existir ainda, é criado pelo telefone.
    name: "Flávia",
    query: "Flávia",
    phone: "6792488744",
    sendAt: "2027-01-11T07:30",
    message: "Oi, Flávia, tudo bem? Aqui é da Fast EPS 👋 Conversamos sobre as molduras em EPS e você ia me mandar as informações depois da viagem. Já voltou? Posso te ajudar com as medidas pra gente seguir com o seu orçamento?",
  },
];

export async function POST(request: NextRequest): Promise<NextResponse> {
  const session = await getSessionFromRequest(request);
  const back = new URL("/admin/agendados", request.url);
  if (session?.role !== "ADMIN") return NextResponse.redirect(back, { status: 303 });
  const form = await request.formData();
  const action = String(form.get("action") ?? "");
  const id = String(form.get("id") ?? "");

  try {
    if (action === "approve") await updateScheduled(id, { approved: true });
    else if (action === "unapprove") await updateScheduled(id, { approved: false });
    else if (action === "approve_all") {
      for (const item of await listScheduled()) if (item.status === "PENDING") await updateScheduled(item.id, { approved: true });
    } else if (action === "cancel") await updateScheduled(id, { status: "CANCELED", reason: `Cancelado por ${session.name}` });
    else if (action === "save") {
      const message = String(form.get("message") ?? "").trim();
      const sendAt = parseLocal(String(form.get("sendAt") ?? ""));
      if (message) await updateScheduled(id, { message });
      if (sendAt) await updateScheduled(id, { sendAt });
      // Qualquer edição exige aprovar de novo.
      await updateScheduled(id, { approved: false });
    } else if (action === "send_now") {
      const result = await runDueScheduledFollowUps({ onlyId: id });
      back.searchParams.set("notice", result.sent > 0 ? "enviado" : "nao_enviado");
    } else if (action === "create") {
      const query = String(form.get("leadQuery") ?? "").trim();
      const message = String(form.get("message") ?? "").trim();
      const sendAt = parseLocal(String(form.get("sendAt") ?? ""));
      if (!query || !message || !sendAt) back.searchParams.set("notice", "dados_incompletos");
      else {
        const found = await prisma.lead.findMany({ where: { OR: [{ name: { contains: query, mode: "insensitive" } }, { profileName: { contains: query, mode: "insensitive" } }, { phone: { contains: query.replace(/\D/g, "") || "__" } }] }, take: 6 });
        if (found.length === 1) await createScheduled({ leadId: found[0]!.id, message, sendAt });
        else back.searchParams.set("notice", found.length === 0 ? "lead_nao_encontrado" : `varios:${found.map((l) => `${l.name ?? l.profileName ?? "?"} (${l.phone.slice(-4)})`).join(", ")}`);
      }
    } else if (action === "seed") {
      const existing = await listScheduled();
      const problems: string[] = [];
      for (const item of SEED) {
        const sendAt = new Date(`${item.sendAt}:00-04:00`);
        if (sendAt.getTime() < Date.now()) {
          problems.push(`${item.name}: a data já passou, agende pelo formulário`);
          continue;
        }
        const digits = item.phone?.replace(/\D/g, "");
        let found = digits ? await prisma.lead.findMany({ where: { phone: { contains: digits.slice(-8) } }, take: 3 }) : [];
        if (found.length === 0 && !digits) {
          found = await prisma.lead.findMany({ where: { OR: [{ name: { contains: item.query, mode: "insensitive" } }, { profileName: { contains: item.query, mode: "insensitive" } }] }, take: 6 });
        }
        if (found.length === 0 && digits) {
          // Telefone novo: cria o lead (celular com DDD; o 55 do Brasil vem na frente).
          found = [await findOrCreateLeadByPhone(`55${digits}`, item.name)];
        }
        if (found.length !== 1) {
          problems.push(`${item.name}: ${found.length === 0 ? "não achei o lead" : `vários (${found.map((l) => `${l.name ?? l.profileName} ${l.phone.slice(-4)}`).join(", ")})`}`);
          continue;
        }
        if (existing.some((e) => e.leadId === found[0]!.id && e.status === "PENDING")) continue;
        await createScheduled({ leadId: found[0]!.id, message: item.message, sendAt });
      }
      if (problems.length) back.searchParams.set("notice", `seed:${problems.join(" | ")}`);
    }
  } catch (error) {
    await logEvent({ scope: "admin", level: "error", message: `Follow-ups agendados (${action}): ${String(error)}` });
    back.searchParams.set("notice", "erro");
  }
  return NextResponse.redirect(back, { status: 303 });
}
