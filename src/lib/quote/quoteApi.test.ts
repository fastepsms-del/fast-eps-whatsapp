import { describe, expect, it } from "vitest";
import { checkSimpleQuote, formatBrPhone, isLeadEligibleForQuote, toApiItem, type QuoteConfig } from "./quoteApi";

const config: QuoteConfig = { baseUrl: "https://x", apiKey: "k", startsAt: new Date("2026-12-10T12:00:00Z") };

describe("quoteApi", () => {
  it("formata celular brasileiro como no exemplo da API", () => {
    expect(formatBrPhone("5567992615428")).toBe("(67) 99261-5428");
    expect(formatBrPhone("556792615428")).toBe("(67) 9261-5428"); // número de 8 dígitos (sem o 9)
  });

  it("só libera atendimento novo e sem humano", () => {
    expect(isLeadEligibleForQuote({ createdAt: new Date("2026-12-10T13:00:00Z"), humanHandoff: false }, config)).toBe(true);
    expect(isLeadEligibleForQuote({ createdAt: new Date("2026-12-09T13:00:00Z"), humanHandoff: false }, config)).toBe(false);
    expect(isLeadEligibleForQuote({ createdAt: new Date("2026-12-10T13:00:00Z"), humanHandoff: true }, config)).toBe(false);
    expect(isLeadEligibleForQuote({ createdAt: new Date("2026-12-10T13:00:00Z"), humanHandoff: false }, null)).toBe(false);
  });

  it("monta o item de moldura por catálogo e sob medida", () => {
    expect(toApiItem({ modelo: "MD-101", metragem_linear: 40 })).toEqual({ produto: "moldura_eps", metragem: 40, catalogo_codigo: "MD-101" });
    expect(toApiItem({ largura_cm: 20, altura_cm: 30, metragem_linear: 25 })).toEqual({ produto: "moldura_eps", metragem: 25, largura_cm: 20, altura_cm: 30 });
  });
});

describe("pedido simples x complexo", () => {
  const ok = { modelo: "MD-101", metragem_linear: 20 };

  it("aceita pedido simples sem instalação", () => {
    expect(checkSimpleQuote([ok, { largura_cm: 10, altura_cm: 15, metragem_linear: 15 }], false).simple).toBe(true);
  });

  it("manda para a equipe: instalação, muitos itens, muitos metros ou dados faltando", () => {
    expect(checkSimpleQuote([ok], true).simple).toBe(false);
    expect(checkSimpleQuote([ok, ok, ok, ok], false).simple).toBe(false);
    expect(checkSimpleQuote([{ modelo: "MD-101", metragem_linear: 150 }], false).simple).toBe(false);
    expect(checkSimpleQuote([{ metragem_linear: 10 }], false).simple).toBe(false);
    expect(checkSimpleQuote([], false).simple).toBe(false);
  });

  it("libera só os números da lista de teste quando ela existe", () => {
    process.env.ORCAMENTO_TESTE_TELEFONES = "67999990001";
    const lead = { createdAt: new Date("2026-12-10T13:00:00Z"), humanHandoff: false };
    expect(isLeadEligibleForQuote({ ...lead, phone: "5567999990001" }, config)).toBe(true);
    expect(isLeadEligibleForQuote({ ...lead, phone: "5567988887777" }, config)).toBe(false);
    delete process.env.ORCAMENTO_TESTE_TELEFONES;
  });
});

describe("checkSimpleQuote: falta de dado x pedido complexo", () => {
  it("sem medida vira 'dados' (a IA pergunta), não 'complexo'", () => {
    const r = checkSimpleQuote([{ metragem_linear: 10 }], false);
    expect(r.simple).toBe(false);
    expect(r.kind).toBe("dados");
  });
  it("instalação é 'complexo'", () => {
    const r = checkSimpleQuote([{ modelo: "ripadinho", metragem_linear: 10 }], true);
    expect(r.kind).toBe("complexo");
  });
});

import { roundUpLinearMeters } from "./quoteApi";
describe("roundUpLinearMeters (máquina de corte de 1 m)", () => {
  it.each([
    [8.5, 9], [8.75, 9], [8.2, 9], [8.1, 9], [9.1, 10], [9.15, 10], [9.5, 10], [7.5, 8], [8, 8], [9, 9], [0.4, 1], [12, 12],
  ])("%s -> %s", (input, expected) => {
    expect(roundUpLinearMeters(input)).toBe(expected);
  });
  it("não mexe em valores inválidos", () => {
    expect(Number.isNaN(roundUpLinearMeters(Number.NaN))).toBe(true);
  });
});

describe("toApiItem: largura x altura vence modelo descritivo", () => {
  it("não manda catalogo_codigo quando há largura e altura", () => {
    expect(toApiItem({ modelo: "Fachada frontal (estimado padrão)", largura_cm: 10, altura_cm: 15, metragem_linear: 8.2 })).toEqual({ produto: "moldura_eps", metragem: 9, largura_cm: 10, altura_cm: 15 });
  });
  it("usa o código do catálogo quando não há medidas", () => {
    expect(toApiItem({ modelo: "ripadinho", metragem_linear: 8 })).toEqual({ produto: "moldura_eps", metragem: 8, catalogo_codigo: "ripadinho" });
  });
});
