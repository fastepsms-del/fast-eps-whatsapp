import { describe, expect, it } from "vitest";
import { buildSystemPrompt } from "./systemPrompt";
import { DEFAULT_KNOWLEDGE_BASE } from "@/lib/config/defaults";
import type { Lead } from "@prisma/client";

function fakeLead(overrides: Partial<Lead> = {}): Lead {
  return {
    id: "lead_1",
    phone: "5511999999999",
    name: null,
    profileName: "Cliente Teste",
    city: null,
    productInterest: "INDEFINIDO",
    quantity: null,
    measurements: null,
    hasProject: null,
    hasPhoto: false,
    desiredDate: null,
    wantsQuote: false,
    notes: null,
    status: "NOVO",
    temperature: "DESCONHECIDA",
    source: "DESCONHECIDA",
    humanHandoff: false,
    humanHandoffReason: null,
    humanHandoffCategory: null,
    humanHandoffAt: null,
    followUpCount: 0,
    lastFollowUpAt: null,
    followUpPaused: false,
    lastInboundAt: null,
    lastOutboundAt: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  } as Lead;
}

describe("buildSystemPrompt", () => {
  it("inclui o nome da empresa e a regra de não inventar informação", () => {
    const prompt = buildSystemPrompt({ knowledgeBase: DEFAULT_KNOWLEDGE_BASE, lead: fakeLead() });
    expect(prompt).toContain("Fast EPS");
    expect(prompt).toContain("NUNCA INVENTAR");
  });

  it("nunca inventa tempo de mercado quando não cadastrado", () => {
    const knowledgeBase = { ...DEFAULT_KNOWLEDGE_BASE, COMPANY_INFO: { ...DEFAULT_KNOWLEDGE_BASE.COMPANY_INFO, yearsInBusiness: null } };
    const prompt = buildSystemPrompt({ knowledgeBase, lead: fakeLead() });
    expect(prompt).toContain("NÃO CADASTRADO");
    expect(prompt).not.toMatch(/há \d+ anos/i);
  });

  it("reflete os dados já conhecidos do lead para não repetir perguntas", () => {
    const lead = fakeLead({ city: "Curitiba", productInterest: "MOLDURA_EPS", measurements: "3m x 1,2m" });
    const prompt = buildSystemPrompt({ knowledgeBase: DEFAULT_KNOWLEDGE_BASE, lead });
    expect(prompt).toContain("Curitiba");
    expect(prompt).toContain("MOLDURA_EPS");
    expect(prompt).toContain("3m x 1,2m");
  });

  it("indica corretamente se está dentro ou fora do horário comercial", () => {
    const withinHours = new Date("2026-01-14T13:00:00Z"); // 10h em São Paulo, quarta-feira
    const outsideHours = new Date("2026-01-14T23:00:00Z"); // 20h em São Paulo

    const promptWithin = buildSystemPrompt({ knowledgeBase: DEFAULT_KNOWLEDGE_BASE, lead: fakeLead(), now: withinHours });
    const promptOutside = buildSystemPrompt({ knowledgeBase: DEFAULT_KNOWLEDGE_BASE, lead: fakeLead(), now: outsideHours });

    expect(promptWithin).toContain("estamos DENTRO");
    expect(promptOutside).toContain("estamos FORA");
  });

  it("nunca promete preço quando não há tabela cadastrada", () => {
    const prompt = buildSystemPrompt({ knowledgeBase: DEFAULT_KNOWLEDGE_BASE, lead: fakeLead() });
    expect(prompt).toContain("SEM tabela de preço cadastrada");
  });
});

describe("regras comerciais da Fast EPS", () => {
  const prompt = buildSystemPrompt({ knowledgeBase: DEFAULT_KNOWLEDGE_BASE, lead: fakeLead() });

  it("inclui os dois preços do painel e o cálculo por metro quadrado / linear", () => {
    expect(prompt).toContain('"price":139');
    expect(prompt).toContain('"price":129');
    expect(prompt).toContain("METRO LINEAR");
    expect(prompt).toContain("METRO");
  });

  it("explica medição gratuita só em Campo Grande e as três modalidades", () => {
    expect(prompt).toContain("SEM custo adicional");
    expect(prompt).toContain("SÓ ENTREGA");
    expect(prompt).toContain("TREINAR");
  });

  it("não tem tabela de preço para moldura", () => {
    expect(prompt).toContain("Molduras em EPS: SEM tabela de preço cadastrada");
  });
});

describe("conhecimento adicional", () => {
  const prompt = buildSystemPrompt({ knowledgeBase: DEFAULT_KNOWLEDGE_BASE, lead: fakeLead() });

  it("conhece forro, garantia, endereço, desde 2018 e economia", () => {
    expect(prompt).toContain("Forro em EPS");
    expect(prompt).toContain("5 ANOS DE GARANTIA");
    expect(prompt).toContain("Vanderlei Pavão, 275");
    expect(prompt).toContain("desde 2018");
    expect(prompt).toContain("15% a 30%");
    expect(prompt).toContain("tela de fibra de vidro");
  });
});

describe("pagamento, prazo e perfil", () => {
  const prompt = buildSystemPrompt({ knowledgeBase: DEFAULT_KNOWLEDGE_BASE, lead: fakeLead() });

  it("conhece pagamento, prazo e instalação", () => {
    expect(prompt).toContain("50% de entrada");
    expect(prompt).toContain("até 10x");
    expect(prompt).toContain("de 10 a 15 dias");
    expect(prompt).toContain("mais perto de 10");
    expect(prompt).toContain("1 a 4 ou 5 dias");
    expect(prompt).toContain("instagram.com/fast_eps");
    expect(prompt).toContain("Não existe pedido mínimo");
  });

  it("trata o 'vou pensar' pedindo os outros orçamentos", () => {
    expect(prompt).toMatch(/outros\s+orçamentos/);
  });
});

describe("conversa já atendida pela equipe", () => {
  const prompt = buildSystemPrompt({ knowledgeBase: DEFAULT_KNOWLEDGE_BASE, lead: fakeLead() });

  it("manda a IA responder normalmente, sem transferir só porque um humano falou antes", () => {
    expect(prompt).toContain("RESPONDA NORMALMENTE");
    expect(prompt).not.toContain("Atendente humano já está respondendo esta conversa");
  });

  it("sabe responder de que cidade somos", () => {
    expect(prompt).toContain("Campo Grande");
    expect(prompt).toContain("Vanderlei Pavão, 275");
  });
});

describe("orçamento automático de molduras", () => {
  it("só aparece no prompt quando a integração está ligada", () => {
    const off = buildSystemPrompt({ knowledgeBase: DEFAULT_KNOWLEDGE_BASE, lead: fakeLead() });
    const on = buildSystemPrompt({ knowledgeBase: DEFAULT_KNOWLEDGE_BASE, lead: fakeLead(), quoteEnabled: true });
    expect(off).not.toContain("solicitar_orcamento_moldura");
    expect(on).toContain("solicitar_orcamento_moldura");
    expect(on).toContain("no máximo 1 metro");
    expect(on).toContain("NUNCA cite valores");
  });
});

describe("perguntas essenciais e catálogo", () => {
  const prompt = buildSystemPrompt({ knowledgeBase: DEFAULT_KNOWLEDGE_BASE, lead: fakeLead() });

  it("exige a localização antes de passar para a equipe", () => {
    expect(prompt).toContain("PERGUNTAS ESSENCIAIS ANTES DE PASSAR PARA A EQUIPE");
    expect(prompt).toContain("DE ONDE É a obra");
    expect(prompt).toContain("frete");
  });

  it("explica o catálogo 3D como estimativa e indica o Instagram para obras", () => {
    expect(prompt).toContain("CATÁLOGO 3D");
    expect(prompt).toContain("Não é o valor final");
    expect(prompt).toContain("@fast_eps");
    expect(prompt).toContain("ainda não está cadastrado");
  });

  it("usa o link do catálogo quando ele está configurado", () => {
    process.env.CATALOGO_URL = "https://exemplo.com/catalogo";
    const withLink = buildSystemPrompt({ knowledgeBase: DEFAULT_KNOWLEDGE_BASE, lead: fakeLead() });
    delete process.env.CATALOGO_URL;
    expect(withLink).toContain("https://exemplo.com/catalogo");
    expect(withLink).not.toContain("ainda não está cadastrado");
  });
});
