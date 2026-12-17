import type { Message } from "@prisma/client";
import type { Qualification } from "./qualificationStore";

interface Signal {
  key: "prazo" | "pesquisa" | "decisao" | "etapa" | "verba";
  asked: RegExp; // a IA já tocou neste assunto nas mensagens dela?
  known: (q: Qualification | null) => boolean; // a nota já tem resposta?
  goal: string;
  examples: string[];
}

const isKnown = (v: string | null | undefined) => Boolean(v && v.trim() && !/n[aã]o perguntado|sem data|^-$|desconhecid/i.test(v));

/** Ordem em que a IA vai puxando os sinais de urgência, um por resposta. */
const SIGNALS: Signal[] = [
  {
    key: "prazo",
    asked: /pra quando|para quando|em quanto tempo|quanto tempo (você )?(quer|pretende|precisa)|quando (você )?(quer|pretende|precisa)|prazo/i,
    known: (q) => isKnown(q?.deadline),
    goal: "descobrir PARA QUANDO o cliente quer a fachada/peça pronta (urgência)",
    examples: ["Pra quando você imagina a fachada pronta?", "E você tem uma data em mente pra ficar tudo pronto?"],
  },
  {
    key: "pesquisa",
    asked: /outros? lugares?|outra empresa|j[aá] (viu|cotou|pesquisou|pediu)|h[aá] quanto tempo|comparar/i,
    known: (q) => isKnown(q?.quotes),
    goal: "descobrir se já está pesquisando valores em outros lugares e há quanto tempo (e se já tem projeto/medidas)",
    examples: ["Já chegou a ver valores em outros lugares? Se quiser, te ajudo a comparar o que vem em cada escopo.", "Faz tempo que você tá pesquisando isso?"],
  },
  {
    key: "decisao",
    asked: /quem decide|mais algu[eé]m|engenheiro|arquiteto|s[oó]cio|decide junto|participa da escolha/i,
    known: (q) => isKnown(q?.decision),
    goal: "descobrir se o cliente decide sozinho ou se mais alguém participa (sócio, cônjuge, engenheiro, arquiteto)",
    examples: ["Mais alguém participa da escolha, tipo engenheiro ou arquiteto? Posso mandar um resumo pra facilitar.", "É você mesmo que decide ou tem mais alguém junto nessa?"],
  },
  {
    key: "etapa",
    asked: /reboco|em que fase|etapa|j[aá] (come[cç]ou|est[aá] pronta)|obra (j[aá]|est[aá])/i,
    known: (q) => isKnown(q?.stage),
    goal: "descobrir em que etapa está (reforma de fachada já existente, ou obra com reboco/estrutura pronto, em andamento ou por vir)",
    examples: ["A parte do reboco já está pronta ou ainda vai fazer?", "É reforma da fachada que já existe ou obra nova?"],
  },
  {
    key: "verba",
    asked: /s[oó] pra se planejar|pegando (os )?valores|j[aá] pensa em fechar|valor separado|verba/i,
    known: (q) => isKnown(q?.budget),
    goal: "sentir se o cliente está só planejando ou já pensa em fechar (sem perguntar valor nem pressionar)",
    examples: ["Você está pegando os valores só pra se planejar ou já pensa em fechar logo?"],
  },
];

/**
 * Qual sinal de urgência a IA deve puxar AGORA, de forma sutil. Pula o que a nota já respondeu e o que a IA já perguntou nas
 * últimas mensagens dela (não repete). Devolve null quando já passou por todos ou quando não é hora de perguntar.
 */
export function nextQualificationQuestion(history: Message[], qualification: Qualification | null): { goal: string; examples: string[]; key: string } | null {
  const outbound = history.filter((m) => m.direction === "OUTBOUND" && m.type !== "SYSTEM" && m.content);
  const inboundCount = history.filter((m) => m.direction === "INBOUND").length;
  // Conversa recém-aberta (só um "oi"): primeiro entende o que ele quer.
  if (inboundCount < 2) return null;
  // Não empilha: se a última mensagem da IA já foi uma pergunta de qualificação e o cliente ainda não respondeu, espera.
  const last = history.filter((m) => m.type !== "SYSTEM").at(-1);
  if (last?.direction === "OUTBOUND") return null;
  for (const signal of SIGNALS) {
    if (signal.known(qualification)) continue;
    if (outbound.some((m) => signal.asked.test(m.content ?? ""))) continue;
    return { goal: signal.goal, examples: signal.examples, key: signal.key };
  }
  return null;
}
