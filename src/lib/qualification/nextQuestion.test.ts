import { describe, expect, it } from "vitest";
import type { Message } from "@prisma/client";
import { nextQualificationQuestion } from "./nextQuestion";

const msg = (direction: "INBOUND" | "OUTBOUND", content: string, i: number): Message =>
  ({ id: `m${i}`, leadId: "l", direction, type: "TEXT", content, createdAt: new Date(2026, 0, 1, 10, i) }) as unknown as Message;

describe("nextQualificationQuestion", () => {
  it("não pergunta nada logo no 'oi'", () => {
    expect(nextQualificationQuestion([msg("INBOUND", "oi", 1)], null, { measuresDone: false })).toBeNull();
  });
  it("sem medidas: o foco é medida/projeto, não urgência", () => {
    const history = [msg("INBOUND", "quero moldura", 1), msg("OUTBOUND", "Opa! Pra qual local?", 2), msg("INBOUND", "fachada da casa", 3)];
    const plan = nextQualificationQuestion(history, null, { measuresDone: false });
    expect(plan?.stage).toBe("medidas");
  });
  it("com medidas: começa pelo prazo", () => {
    const history = [msg("INBOUND", "tenho o projeto", 1), msg("OUTBOUND", "Show, manda aí", 2), msg("INBOUND", "[projeto]", 3)];
    const plan = nextQualificationQuestion(history, null, { measuresDone: true });
    expect(plan?.stage).toBe("qualificar");
    expect(plan?.key).toBe("prazo");
  });
  it("não pergunta urgência em duas respostas seguidas", () => {
    const history = [msg("INBOUND", "a", 1), msg("OUTBOUND", "Pra quando você imagina a fachada pronta?", 2), msg("INBOUND", "mês que vem", 3)];
    expect(nextQualificationQuestion(history, null, { measuresDone: true })).toBeNull();
  });
  it("depois de uma resposta sem pergunta, segue para a pesquisa de preços", () => {
    const history = [
      msg("INBOUND", "a", 1), msg("OUTBOUND", "Pra quando você imagina a fachada pronta?", 2), msg("INBOUND", "mês que vem", 3),
      msg("OUTBOUND", "Show, dá tempo sim.", 4), msg("INBOUND", "ótimo", 5),
    ];
    expect(nextQualificationQuestion(history, null, { measuresDone: true })?.key).toBe("pesquisa");
  });
  it("com tudo coletado, combina a ligação uma vez", () => {
    const history = [
      msg("INBOUND", "a", 1), msg("OUTBOUND", "Pra quando você imagina a fachada pronta?", 2), msg("INBOUND", "mês que vem", 3),
      msg("OUTBOUND", "Show.", 4), msg("INBOUND", "ok", 5), msg("OUTBOUND", "Já viu valores em outros lugares?", 6), msg("INBOUND", "sim", 7),
      msg("OUTBOUND", "Entendi.", 8), msg("INBOUND", "ok", 9), msg("OUTBOUND", "Mais alguém participa da escolha?", 10), msg("INBOUND", "só eu", 11),
      msg("OUTBOUND", "Fechado.", 12), msg("INBOUND", "beleza", 13),
    ];
    expect(nextQualificationQuestion(history, null, { measuresDone: true })?.stage).toBe("agendar");
    const withOffer = [...history, msg("OUTBOUND", "Te ligo uns 15 min quando o orçamento sair. Qual horário?", 14), msg("INBOUND", "10h", 15)];
    expect(nextQualificationQuestion(withOffer, null, { measuresDone: true })).toBeNull();
  });
});
