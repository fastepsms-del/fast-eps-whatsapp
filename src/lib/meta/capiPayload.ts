import { createHash } from "node:crypto";

/** Eventos: Contact = lead novo do anúncio; Lead = lead qualificado (temperatura QUENTE); Purchase = fechou. */
export type CapiEvent = "Contact" | "Lead" | "Purchase";

const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

/** Telefone só com dígitos (formato internacional, sem +), como a Meta pede antes do hash. */
export function hashPhone(phone: string): string {
  return sha256(phone.replace(/\D/g, ""));
}

/**
 * Evento com o telefone do cliente (criptografado), para quem usa WhatsApp fora da API oficial.
 * Se houver ctwa_clid E conta WABA, usa o formato oficial de mensagens (atribuição exata ao anúncio).
 */
export function buildCapiPayload(
  event: CapiEvent,
  lead: { id: string; phone: string; ctwaClid?: string | null },
  eventTimeSec: number,
  opts: { wabaId?: string; testCode?: string } = {},
) {
  const official = Boolean(lead.ctwaClid && opts.wabaId);
  const item = official
    ? {
        event_name: event === "Lead" ? "QualifiedLead" : event === "Contact" ? "LeadSubmitted" : "Purchase",
        event_time: eventTimeSec,
        event_id: `${lead.id}-${event}`,
        action_source: "business_messaging",
        messaging_channel: "whatsapp",
        user_data: { whatsapp_business_account_id: opts.wabaId, ctwa_clid: lead.ctwaClid },
      }
    : {
        event_name: event,
        event_time: eventTimeSec,
        event_id: `${lead.id}-${event}`,
        action_source: "chat",
        user_data: { ph: [hashPhone(lead.phone)], external_id: [sha256(lead.id)], country: [sha256("br")] },
        ...(event === "Purchase" ? { custom_data: { currency: "BRL" } } : {}),
      };
  return { data: [item], ...(opts.testCode ? { test_event_code: opts.testCode } : {}) };
}
