import { describe, expect, it } from "vitest";
import { splitReply } from "./splitReply";

describe("splitReply", () => {
  it("mantém resposta curta em uma mensagem", () => {
    expect(splitReply("Oi! Tudo bem? Me conta o que você precisa.")).toHaveLength(1);
  });

  it("resposta longa vira uma única mensagem curta, sem cortar frase", () => {
    const text =
      "Recebemos suas informações aqui! A moldura em EPS é feita sob medida e calculada por metro linear. " +
      "O EPS funciona só como molde, e a resistência vem da argamassa com tela de fibra de vidro, que protege de chuva e sol. " +
      "Você já tem as medidas do local?";
    const parts = splitReply(text);
    expect(parts).toHaveLength(1);
    expect(parts[0]!.length).toBeLessThanOrEqual(240);
    expect(parts[0]).toMatch(/[.!?]$/);
    expect(parts[0]).toContain("Recebemos suas informações");
  });

  it("preserva a frase do link mesmo no fim do texto", () => {
    const text =
      "Montei sua proposta com carinho, conferindo cada medida e cada modelo que você pediu aqui na conversa de hoje. " +
      "Ela leva em conta o que combinamos sobre as molduras da fachada e do muro, inclusive o acabamento. " +
      "Pode abrir por aqui: https://exemplo.com/?p=abc123";
    const parts = splitReply(text);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toContain("https://exemplo.com/?p=abc123");
  });

  it("não corta quando não há ponto bom", () => {
    expect(splitReply("palavra ".repeat(60))).toHaveLength(1);
  });
});
