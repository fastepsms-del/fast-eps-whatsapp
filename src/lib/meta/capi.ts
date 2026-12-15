import { prisma } from "@/lib/db/prisma";
import { logEvent } from "@/lib/logger";
import type { Lead } from "@prisma/client";
import { buildCapiPayload, type CapiEvent } from "./capiPayload";

/**
 * API de Conversões da Meta para mensagens (Click-to-WhatsApp).
 * Funciona sem a API oficial do WhatsApp: usa o telefone do lead (criptografado). Com ctwa_clid + META_WABA_ID usa o formato oficial.
 * Nunca lança erro: falha aqui não pode derrubar o atendimento.
 *
 * Variáveis: META_CAPI_TOKEN, META_DATASET_ID (obrigatórias); META_WABA_ID (opcional).
 * Opcional: META_CAPI_TEST_CODE (eventos de teste no Gerenciador de Eventos) e META_CAPI_DISABLED=1.
 */
const SENT_FIELD = {
  Contact: "capiLeadSentAt",
  Lead: "capiQualifiedSentAt",
  Purchase: "capiPurchaseSentAt",
} as const;

export async function sendConversion(lead: Pick<Lead, "id" | "phone" | "source" | "ctwaClid" | "capiLeadSentAt" | "capiQualifiedSentAt" | "capiPurchaseSentAt">, event: CapiEvent): Promise<void> {
  try {
    const token = process.env.META_CAPI_TOKEN;
    const dataset = process.env.META_DATASET_ID;
    const waba = process.env.META_WABA_ID || undefined;
    if (process.env.META_CAPI_DISABLED === "1" || !token || !dataset) return;

    // Só leads que vieram de anúncio: evita ensinar a Meta com contatos orgânicos.
    if (!lead.ctwaClid && !["TRAFEGO_PAGO", "INSTAGRAM", "FACEBOOK"].includes(lead.source)) return;

    const field = SENT_FIELD[event];
    if (lead[field]) return; // cada evento é enviado uma vez por lead

    const body = buildCapiPayload(event, lead, Math.floor(Date.now() / 1000), { wabaId: waba, testCode: process.env.META_CAPI_TEST_CODE });
    const res = await fetch(`https://graph.facebook.com/v21.0/${dataset}/events?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      await logEvent({ scope: "webhook", level: "error", message: `CAPI ${event} falhou (${res.status})`, metadata: { leadId: lead.id, response: text.slice(0, 500) } });
      return;
    }
    await prisma.lead.update({ where: { id: lead.id }, data: { [field]: new Date() } });
    await logEvent({ scope: "webhook", level: "info", message: `CAPI ${event} enviado`, metadata: { leadId: lead.id } });
  } catch (error) {
    await logEvent({ scope: "webhook", level: "error", message: `CAPI ${event} erro: ${String(error)}`, metadata: { leadId: lead.id } });
  }
}
