import { Type, type FunctionDeclaration } from "@google/genai";

// ============================================================================
// Ferramentas (tool use) que a IA pode chamar durante o atendimento.
//
// A IA nunca decide "na marra" via texto livre o que grava no CRM: ela chama
// estas ferramentas com argumentos estruturados, e o backend é quem de fato
// atualiza o lead no banco. Isso deixa o "cérebro" comercial (prompt) e o
// "estado" (banco) desacoplados e fáceis de auditar/testar.
// ============================================================================

export const LEAD_STATUS_VALUES = [
    "NOVO",
    "EM_ATENDIMENTO",
    "INTERESSADO",
    "AGUARDANDO_INFORMACOES",
    "ORCAMENTO_SOLICITADO",
    "ORCAMENTO_ENVIADO",
    "NEGOCIACAO",
    "AGUARDANDO_RESPOSTA",
    "CONVERTIDO",
    "PERDIDO",
    "ATENDIMENTO_HUMANO",
  ] as const;

export const PRODUCT_INTEREST_VALUES = ["INDEFINIDO", "MOLDURA_EPS", "PAINEL_MONOLITICO", "OUTRO"] as const;

export const LEAD_SOURCE_VALUES = [
    "DESCONHECIDA",
    "TRAFEGO_PAGO",
    "GOOGLE",
    "INSTAGRAM",
    "FACEBOOK",
    "INDICACAO",
    "ORGANICO",
    "OUTRO",
  ] as const;

export const MESSAGE_INTENT_VALUES = [
    "SAUDACAO",
    "MOLDURAS",
    "PAINEL_MONOLITICO",
    "ORCAMENTO",
    "PRECO",
    "MEDIDAS",
    "INSTALACAO",
    "ENTREGA",
    "LOCALIZACAO",
    "DUVIDA_TECNICA",
    "ENVIO_FOTO",
    "ENVIO_PROJETO",
    "COMPRA",
    "RECLAMACAO",
    "ATENDIMENTO_HUMANO",
    "INFORMACAO_INSTITUCIONAL",
    "OUTRO",
  ] as const;

export const HANDOFF_CATEGORY_VALUES = [
    "PEDIDO_EXPLICITO",
    "NEGOCIACAO_PRECO",
    "RECLAMACAO",
    "DUVIDA_TECNICA_COMPLEXA",
    "ANALISE_DE_PROJETO",
    "CONDICAO_COMERCIAL_ESPECIAL",
    "FORA_DA_BASE_DE_CONHECIMENTO",
    "DUVIDA_INSTALACAO",
    "ORCAMENTO_PERSONALIZADO",
    "INTENCAO_DE_COMPRA",
    "OUTRO",
  ] as const;

export const LEAD_TEMPERATURE_VALUES = ["FRIO", "MORNO", "QUENTE"] as const;

export const aiTools: FunctionDeclaration[] = [
  {
        name: "classify_message",
        description:
                "Classifica internamente a intenção da última mensagem do cliente. Uso interno apenas, nunca é " +
                "mostrado ao cliente. Chame isso em toda mensagem recebida do cliente.",
        parameters: {
                type: Type.OBJECT,
                properties: {
                          intent: { type: Type.STRING, enum: [...MESSAGE_INTENT_VALUES] },
                },
                required: ["intent"],
        },
  },
  {
        name: "update_lead",
        description:
                "Atualiza os dados cadastrais/comerciais do lead conforme informações que o cliente forneceu na " +
                "conversa. Envie apenas os campos que mudaram ou que foram informados agora — nunca envie um campo " +
                "com valor inventado.",
        parameters: {
                type: Type.OBJECT,
                properties: {
                          name: { type: Type.STRING, description: "Nome do cliente, se informado" },
                          city: { type: Type.STRING, description: "Cidade da obra/projeto, se informada" },
                          productInterest: { type: Type.STRING, enum: [...PRODUCT_INTEREST_VALUES] },
                          quantity: { type: Type.STRING, description: "Quantidade aproximada em texto livre, ex: '30 metros'" },
                          measurements: { type: Type.STRING, description: "Medidas informadas pelo cliente, em texto livre" },
                          hasProject: { type: Type.BOOLEAN, description: "Se o cliente possui projeto arquitetônico/estrutural" },
                          hasPhoto: { type: Type.BOOLEAN, description: "Se o cliente já enviou foto de referência do local/obra" },
                          desiredDate: { type: Type.STRING, description: "Quando pretende realizar a obra, em texto livre" },
                          wantsQuote: { type: Type.BOOLEAN, description: "Se o cliente demonstrou querer orçamento" },
                          source: { type: Type.STRING, enum: [...LEAD_SOURCE_VALUES], description: "Origem do lead, se mencionada" },
                          temperature: { type: Type.STRING, enum: [...LEAD_TEMPERATURE_VALUES], description: "Temperatura comercial percebida do lead" },
                          notes: { type: Type.STRING, description: "Observação curta relevante para a equipe comercial" },
                },
        },
  },
  {
        name: "set_lead_status",
        description: "Atualiza o status do lead no funil de atendimento.",
        parameters: {
                type: Type.OBJECT,
                properties: {
                          status: { type: Type.STRING, enum: [...LEAD_STATUS_VALUES] },
                },
                required: ["status"],
        },
  },
  {
        name: "request_human_handoff",
        description:
                "Sinaliza que a conversa deve ser transferida para um atendente humano e que a IA deve parar de " +
                "responder automaticamente até a equipe reativar. Use nas situações previstas nas regras de " +
                "transferência (pedido explícito, reclamação, dúvida técnica complexa, análise " +
                "de projeto, condição comercial especial, pergunta fora da base de conhecimento, dúvida sobre " +
                "instalação não confirmada, orçamento personalizado, ou intenção clara de compra que dependa de " +
                "intervenção humana).",
        parameters: {
                type: Type.OBJECT,
                properties: {
                          category: { type: Type.STRING, enum: [...HANDOFF_CATEGORY_VALUES] },
                          reason: { type: Type.STRING, description: "Resumo curto do motivo, para a equipe entender o contexto rapidamente" },
                },
                required: ["category", "reason"],
        },
  },
  ];

/**
 * Só entra na lista de ferramentas da IA quando a integração de orçamento está ligada e o atendimento é novo.
 * A IA envia os dados do pedido; o sistema calcula tudo, e a IA nunca recebe nem cita valores.
 */
/** Nota de qualificação do lead (urgência), preenchida aos poucos conforme a conversa revela os sinais. Fica só no CRM. */
export const registrarQualificacaoTool: FunctionDeclaration = {
  name: "registrar_qualificacao",
  description:
    "Registra no CRM a qualificação do lead (nota de urgência de 0 a 10 e os sinais) com o que já foi descoberto na conversa. Chame sempre que " +
    "aprender um sinal novo (prazo, etapa da obra, verba, quem decide, cotação) ou quando o cliente recusar. Uso interno: nunca escreva isso ao cliente.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      prioridade: { type: Type.STRING, enum: ["QUENTE", "MORNO", "PLANEJANDO", "PESQUISANDO"], description: "QUENTE 8-10, MORNO 5-7, PLANEJANDO 3-4, PESQUISANDO 0-2" },
      nota: { type: Type.NUMBER, description: "Total de 0 a 10 (soma dos 5 sinais, 0 a 2 cada)" },
      resumo: { type: Type.STRING, description: "O que o cliente quer, em uma frase" },
      prazo: { type: Type.STRING, description: "Para quando quer pronto, ou 'não perguntado'" },
      etapa: { type: Type.STRING, description: "Etapa da obra/fachada, ou 'não perguntado'" },
      verba: { type: Type.STRING, description: "Situação da verba, ou 'não perguntado'" },
      decisao: { type: Type.STRING, description: "Quem decide (sozinho, sócio, arquiteto...), ou 'não perguntado'" },
      cotacao: { type: Type.STRING, description: "Já cotou em outro lugar? Tem projeto/medidas? Ou 'não perguntado'" },
      data_retomada: { type: Type.STRING, description: "Data sugerida para retomar o contato, ou 'sem data'" },
      proxima_acao: { type: Type.STRING, description: "O que o humano deve fazer agora" },
      aceitou_ligacao: { type: Type.STRING, enum: ["SIM", "NAO", "PENDENTE"], description: "O cliente aceitou a ligação de 15 a 20 min? PENDENTE se ainda não foi oferecida ou respondida" },
      motivo_recusa: { type: Type.STRING, description: "Se não aceitou a ligação, o motivo dito por ele" },
      periodo_ligacao: { type: Type.STRING, description: "Período ou horário combinado para a ligação (manhã, tarde, 10h...)" },
      resumo_curto: { type: Type.STRING, description: "Uma frase para a equipe, ex.: 'Bem interessado, aceitou a ligação (tarde), prazo 30 dias'" },
    },
    required: ["prioridade", "nota", "resumo"],
  },
};

// Sempre disponível para a IA (a qualificação vale para todo lead).
aiTools.push(registrarQualificacaoTool);

export interface RegistrarQualificacaoArgs {
  prioridade: "QUENTE" | "MORNO" | "PLANEJANDO" | "PESQUISANDO";
  nota: number;
  resumo: string;
  prazo?: string;
  etapa?: string;
  verba?: string;
  decisao?: string;
  cotacao?: string;
  data_retomada?: string;
  proxima_acao?: string;
  aceitou_ligacao?: "SIM" | "NAO" | "PENDENTE";
  motivo_recusa?: string;
  periodo_ligacao?: string;
  resumo_curto?: string;
}

export const solicitarOrcamentoMolduraTool: FunctionDeclaration = {
  name: "solicitar_orcamento_moldura",
  description:
    "Cadastra o cliente e solicita ao sistema de orçamentos da Fast EPS o orçamento de MOLDURAS EM EPS. Chame SOMENTE quando já " +
    "tiver o nome do cliente e as medidas de todos os itens (modelo ou largura x altura, e a metragem linear de cada um). O sistema " +
    "faz o cálculo e devolve um link do orçamento. Nunca chame para painel monolítico, projeto em PDF ou pedido que dependa de " +
    "análise humana.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      nome: { type: Type.STRING, description: "Nome completo do cliente" },
      cidade: { type: Type.STRING, description: "Cidade da obra, se informada" },
      endereco: { type: Type.STRING, description: "Endereço da obra, se informado" },
      itens: {
        type: Type.ARRAY,
        description: "Um item por moldura diferente (modelo ou largura x altura), cada um com os SEUS metros lineares. Não converta em peças: o sistema faz isso.",
        items: {
          type: Type.OBJECT,
          properties: {
            modelo: { type: Type.STRING, description: "Código ou nome do modelo do catálogo, se o cliente escolheu um (ex.: Beaux-Arts, ripadinho)" },
            largura_cm: { type: Type.NUMBER, description: "Largura em cm, para moldura sob medida" },
            altura_cm: { type: Type.NUMBER, description: "Altura em cm, para moldura sob medida" },
            metragem_linear: { type: Type.NUMBER, description: "Metros lineares totais deste item" },
          },
          required: ["metragem_linear"],
        },
      },
      precisa_instalacao: { type: Type.BOOLEAN, description: "true se o cliente quer que a Fast EPS faça a instalação; false se é só o material (sem instalação)" },
      observacoes: { type: Type.STRING, description: "Observação curta que APARECE NA PROPOSTA para o cliente: só informação útil a ele (ex.: local da obra). Nada interno, nada de 'estimado' ou 'teste'." },
    },
    required: ["nome", "itens", "precisa_instalacao"],
  },
};

export interface SolicitarOrcamentoMolduraArgs {
  nome: string;
  cidade?: string;
  endereco?: string;
  itens: Array<{ modelo?: string; largura_cm?: number; altura_cm?: number; metragem_linear: number }>;
  precisa_instalacao?: boolean;
  observacoes?: string;
}

export interface UpdateLeadArgs {
    name?: string;
    city?: string;
    productInterest?: (typeof PRODUCT_INTEREST_VALUES)[number];
    quantity?: string;
    measurements?: string;
    hasProject?: boolean;
    hasPhoto?: boolean;
    desiredDate?: string;
    wantsQuote?: boolean;
    source?: (typeof LEAD_SOURCE_VALUES)[number];
    temperature?: (typeof LEAD_TEMPERATURE_VALUES)[number];
    notes?: string;
}

export interface SetLeadStatusArgs {
    status: (typeof LEAD_STATUS_VALUES)[number];
}

export interface RequestHumanHandoffArgs {
    category: (typeof HANDOFF_CATEGORY_VALUES)[number];
    reason: string;
}

export interface ClassifyMessageArgs {
    intent: (typeof MESSAGE_INTENT_VALUES)[number];
}
