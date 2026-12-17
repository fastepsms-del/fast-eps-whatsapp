import { describe, expect, it } from "vitest";
import type { Message } from "@prisma/client";
import { nextQualificationQuestion } from "./nextQuestion";

const msg = (direction: "INBOUND" | "OUTBOUND", content: string, i: number): Message =>
  ({ id: `m${i}`, leadId: "l", direction, type: "TEXT", content, createdAt: new Date(2026, 0, 1, 10, i) }) as unknown as Message;

describe("nextQualificationQuestion", () => {
  it("não pergunta nada logo no 'oi'", () => {
    expect(nextQualificationQuestion([msg("INBOUND", "oi", 1)], null)).toBeNull();
  });
  it("começa pelo prazo quando a conversa já andou", () => {
    const history = [msg("INBOUND", "quero moldura", 1), msg("OUTBOUND", "Opa! Pra qual local?", 2), msg("INBOUND", "fachada da casa", 3)];
    expect(nextQualificationQuestion(history, null)?.key).toBe("prazo");
  });
  it("não repete o que a IA já perguntou e passa para o próximo sinal", () => {
    const history = [msg("INBOUND", "quero moldura", 1), msg("OUTBOUND", "Pra quando você imagina a fachada pronta?", 2), msg("INBOUND", "mês que vem", 3)];
    expect(nextQualificationQuestion(history, null)?.key).toBe("pesquisa");
  });
  it("espera quando a última mensagem foi da IA", () => {
    const history = [msg("INBOUND", "a", 1), msg("INBOUND", "b", 2), msg("OUTBOUND", "Quer ver modelos?", 3)];
    expect(nextQualificationQuestion(history, null)).toBeNull();
  });
});
