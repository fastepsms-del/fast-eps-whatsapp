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

describe("sanitizeReply: chamadas de ferramenta escritas como texto", () => {
  it("remove o vazamento visto pelo cliente", () => {
    const leaked =
      "Claro! Vou verificar isso para você.\nclassify_message(intent='ORCAMENTO')\nupdate_lead(product_of_interest='MOLDURA_EPS', temperature='QUENTE')\nset_lead_status(status='EM_ATENDIMENTO')";
    expect(sanitizeReply(leaked)).toBe("Claro! Vou verificar isso para você.");
  });

  it("remove também em bloco de código e deixa vazio se só havia chamadas", () => {
    expect(sanitizeReply("```python\nclassify_message(intent='OUTRO')\n```")).toBe("");
    expect(sanitizeReply("Oi! Tudo bem? update_lead(name='Ana')")).toBe("Oi! Tudo bem?");
  });

  it("não mexe em texto normal que cita parênteses", () => {
    const text = "A moldura (sob medida) é calculada por metro linear.";
    expect(sanitizeReply(text)).toBe(text);
  });
});

describe("sanitizeReply (nota interna)", () => {
  it("corta tudo depois de ---INTERNO---", () => {
    expect(sanitizeReply("Show, anotei aqui! Pra quando você quer a fachada?\n---INTERNO---\nPrioridade: QUENTE (9/10)")).toBe("Show, anotei aqui! Pra quando você quer a fachada?");
  });
  it("remove registrar_qualificacao escrito como texto", () => {
    expect(sanitizeReply("Beleza! registrar_qualificacao(prioridade='QUENTE', nota=9)")).toBe("Beleza!");
  });
});
