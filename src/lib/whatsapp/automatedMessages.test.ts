import { describe, expect, it } from "vitest";
import { isAutomatedMessage } from "./automatedMessages";

describe("mensagens automáticas", () => {
  it("reconhece saudação e ausência do WhatsApp Business", () => {
    expect(isAutomatedMessage("Teste EPS agradece seu contato. Em breve um especialista entrará em contato com você.")).toBe(true);
    expect(isAutomatedMessage("Fast Eps Comercial agradece seu contato. Em breve um especialista falará com você.")).toBe(true);
    expect(isAutomatedMessage("No momento não estamos disponíveis. Retornaremos assim que possível.")).toBe(true);
  });

  it("reconhece o texto pré-preenchido do anúncio, só quando é a mensagem inteira", () => {
    expect(isAutomatedMessage("Oi, como podemos ajudar?")).toBe(true);
    expect(isAutomatedMessage("Oi, quero fazer meu orçamento em painéis monolíticos")).toBe(false);
  });

  it("não confunde conversa de gente com automática", () => {
    expect(isAutomatedMessage("Bom dia! Te mando o orçamento em instantes.")).toBe(false);
    expect(isAutomatedMessage("")).toBe(false);
    expect(isAutomatedMessage(null)).toBe(false);
  });
});

describe("mensagens automáticas reais da Fast EPS", () => {
  it("reconhece a ausência e o questionário automático", () => {
    expect(
      isAutomatedMessage(
        "Agradecemos sua mensagem. Não estamos disponíveis no momento, mas responderemos assim que possível. Nosso horário de atendimento é: Segunda a Sexta: das 7:30h às 17:00h.",
      ),
    ).toBe(true);
    expect(isAutomatedMessage("Para adiantar seu atendimento, por favor, nos informe: 1. Você busca Molduras em EPS ... (Esta é uma mensagem automática)")).toBe(true);
  });
});
