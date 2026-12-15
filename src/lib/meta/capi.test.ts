import { describe, expect, it } from "vitest";
import { buildCapiPayload, hashPhone } from "./capiPayload";
import { findCtwaClid } from "@/lib/whatsapp/evolutionWebhook";

const lead = { id: "L1", phone: "556781234567" };

describe("buildCapiPayload", () => {
  it("sem API oficial: usa telefone criptografado e origem chat", () => {
    const item = buildCapiPayload("Lead", lead, 1700000000).data[0] as any;
    expect(item).toMatchObject({ event_name: "Lead", action_source: "chat", event_id: "L1-Lead" });
    expect(item.user_data.ph[0]).toBe(hashPhone("+55 67 8123-4567"));
    expect(JSON.stringify(item)).not.toContain("556781234567");
  });
  it("com ctwa_clid e WABA: usa o formato oficial de mensagens", () => {
    const item = buildCapiPayload("Lead", { ...lead, ctwaClid: "CLID" }, 1, { wabaId: "9" }).data[0] as any;
    expect(item).toMatchObject({ event_name: "QualifiedLead", action_source: "business_messaging", user_data: { ctwa_clid: "CLID", whatsapp_business_account_id: "9" } });
  });
  it("Purchase leva a moeda e o código de teste vai junto", () => {
    const p = buildCapiPayload("Purchase", lead, 1, { testCode: "T1" }) as any;
    expect(p.data[0].custom_data.currency).toBe("BRL");
    expect(p.test_event_code).toBe("T1");
  });
});

describe("findCtwaClid", () => {
  it("acha o id nos dois formatos de nome", () => {
    expect(findCtwaClid({ x: { contextInfo: { externalAdReply: { ctwaClid: "A1" } } } })).toBe("A1");
    expect(findCtwaClid({ a: { ctwa_clid: "B2" } })).toBe("B2");
  });
  it("devolve undefined quando não há", () => expect(findCtwaClid({ conversation: "oi" })).toBeUndefined());
});
