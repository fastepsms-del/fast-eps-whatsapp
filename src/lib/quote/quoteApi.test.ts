import { describe, expect, it } from "vitest";
import { formatBrPhone, isLeadEligibleForQuote, toApiItem, type QuoteConfig } from "./quoteApi";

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
    expect(toApiItem({ modelo: "MD-101", metragem_linear: 40 })).toEqual({ produto: "moldura_eps", metragem_linear: 40, modelo: "MD-101" });
    expect(toApiItem({ largura_cm: 20, altura_cm: 30, metragem_linear: 25 })).toEqual({ produto: "moldura_eps", metragem_linear: 25, largura_cm: 20, altura_cm: 30 });
  });
});
