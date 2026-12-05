import { describe, expect, it } from "vitest";
import { splitReply } from "./splitReply";

describe("splitReply", () => {
  it("mantém resposta curta em uma mensagem", () => {
    expect(splitReply("Oi! Tudo bem? Me conta o que você precisa.")).toHaveLength(1);
  });

  it("divide resposta média em duas, cortando em fim de frase", () => {
    const text =
      "A moldura em EPS é feita sob medida e o cálculo é por metro linear, então o valor depende das medidas do seu muro. " +
      "O EPS funciona só como molde, e a resistência vem da argamassa com tela de fibra de vidro, que protege de chuva e sol. " +
      "Você já tem as medidas do local?";
    const parts = splitReply(text);
    expect(parts).toHaveLength(2);
    expect(parts.join(" ")).toBe(text);
    expect(parts[0]).toMatch(/[.!?]$/);
  });

  it("prefere cortar no parágrafo", () => {
    const first = "A moldura é feita sob medida e calculada por metro linear, então depende das medidas do seu muro e do modelo escolhido.";
    const second = "Você já tem as medidas do local ou prefere que a gente tire? Em Campo Grande, a visita para medir não tem custo.";
    const parts = splitReply(`${first}\n\n${second}`);
    expect(parts).toEqual([first, second]);
  });

  it("não corta quando não há ponto bom", () => {
    expect(splitReply("palavra ".repeat(60))).toHaveLength(1);
  });
});
