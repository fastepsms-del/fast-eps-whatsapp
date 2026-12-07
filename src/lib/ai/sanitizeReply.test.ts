import { describe, expect, it } from "vitest";
import { sanitizeReply } from "./sanitizeReply";

describe("sanitizeReply", () => {
  it("remove os avisos e a assinatura que apareceram na mensagem enviada ao cliente", () => {
    const raw =
      "Oi! Você busca moldura ou painel?\n\nAtenciosamente, Equipe Fast EPS.\n\n(Esta é uma mensagem automática)\n(Esta mensagem foi enviada manualmente por um atendente humano, não por você)";
    expect(sanitizeReply(raw)).toBe("Oi! Você busca moldura ou painel?");
  });

  it("remove marcador interno do histórico", () => {
    expect(sanitizeReply("[MENSAGEM ENVIADA MANUALMENTE POR UM ATENDENTE HUMANO, NÃO POR VOCÊ]: Oi, tudo bem?")).toBe("Oi, tudo bem?");
  });

  it("não mexe em resposta normal", () => {
    const text = "A moldura é sob medida (calculada por metro linear). Você já tem as medidas?";
    expect(sanitizeReply(text)).toBe(text);
  });
});
