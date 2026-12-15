import { describe, expect, it } from "vitest";
import { buildCapiPayload } from "./capiPayload";
import { findCtwaClid } from "@/lib/whatsapp/evolutionWebhook";

describe("buildCapiPayload", () => {
  it("monta o evento de mensagens do WhatsApp", () => {
    const p = buildCapiPayload("QualifiedLead", "CLID", "123", 1700000000);
    expect(p.data[0]).toMatchObject({ event_name: "QualifiedLead", action_source: "business_messaging", messaging_channel: "whatsapp", user_data: { whatsapp_business_account_id: "123", ctwa_clid: "CLID" } });
  });
  it("inclui o código de teste quando existe", () => {
    expect(buildCapiPayload("Purchase", "C", "1", 1, "TEST1")).toHaveProperty("test_event_code", "TEST1");
  });
});

describe("findCtwaClid", () => {
  it("acha o id em qualquer nível, nos dois formatos de nome", () => {
    expect(findCtwaClid({ extendedTextMessage: { contextInfo: { externalAdReply: { ctwaClid: "A1" } } } })).toBe("A1");
    expect(findCtwaClid({ a: { ctwa_clid: "B2" } })).toBe("B2");
  });
  it("devolve undefined quando não há", () => {
    expect(findCtwaClid({ conversation: "oi" })).toBeUndefined();
  });
});
