import type { Message } from "@prisma/client";
import type { Qualification } from "./qualificationStore";

interface Signal {
  key: "prazo" | "pesquisa" | "decisao";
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
];

export interface QuestionPlan {
  /** "medidas": ainda falta medida/projeto (essencial). "qualificar": medidas ok, agora a conversa leve de urgência. */
  stage: "medidas" | "qualificar" | "agendar";
  goal: string;
  examples: string[];
  key: string;
}

/**
 * Passo a passo da prospecção:
 *  1) MEDIDAS/PROJETO primeiro (essencial) — sem perguntas de urgência ainda.
 *  2) Com as medidas completas: avisa que foi para a parte de orçamentos e começa a qualificar de forma leve
 *     (prazo, pesquisa de preços e quem decide), UMA pergunta por vez, alternando com respostas normais (nada de interrogatório).
 */
export function nextQualificationQuestion(history: Message[], qualification: Qualification | null, opts: { measuresDone: boolean }): QuestionPlan | null {
  const visible = history.filter((m) => m.type !== "SYSTEM");
  const inboundCount = visible.filter((m) => m.direction === "INBOUND").length;
  // Conversa recém-aberta (só um "oi"): primeiro entende o que ele quer.
  if (inboundCount < 2) return null;
  // Não empilha: se a última mensagem foi da IA, espera o cliente.
  if (visible.at(-1)?.direction === "OUTBOUND") return null;

  if (!opts.measuresDone) {
    return {
      stage: "medidas",
      key: "medidas",
      goal: "conseguir as MEDIDAS (ou o projeto/foto do local), que é o essencial agora",
      examples: ["Você já tem as medidas ou o projeto em mãos? Se tiver, pode mandar por aqui.", "Se ainda não mediu, sem problema: me manda uma foto do local que a gente vê como ajudar."],
    };
  }

  const outbound = visible.filter((m) => m.direction === "OUTBOUND" && m.content);
  // Ritmo leve: se na última resposta a IA já fez pergunta de qualificação, esta resposta vai sem pergunta nova.
  const lastTwo = outbound.slice(-1);
  if (SIGNALS.some((sig) => lastTwo.some((m) => sig.asked.test(m.content ?? "")))) return null;

  for (const signal of SIGNALS) {
    if (signal.known(qualification)) continue;
    if (outbound.some((m) => signal.asked.test(m.content ?? ""))) continue;
    return { stage: "qualificar", goal: signal.goal, examples: signal.examples, key: signal.key };
  }

  // Última parte da conversa: com tudo coletado, a IA combina a ligação de 15–20 min para depois do orçamento (uma vez).
  const callOffered = outbound.some((m) => CALL_OFFERED.test(m.content ?? ""));
  if (!callOffered) {
    return {
      stage: "agendar",
      key: "ligacao",
      goal: "combinar a ligação de 15 a 20 minutos para o dia em que o orçamento sair",
      examples: [
        "Anotei tudo! O orçamento tem prazo de 1 a 4 dias. Assim que sair, te ligo uns 15 min: você vê item por item, ajusta o que quiser na hora e já sai sabendo a data de produção. Qual horário costuma ser melhor pra você, 10h ou 15h?",
      ],
    };
  }
  return null;
}

/** A IA já ofereceu/combinou a ligação nas mensagens dela? */
const CALL_OFFERED = /te lig(o|amos)|(vou|a gente|podemos) (te )?ligar|liga[çc][aã]o|15 (a 20 )?min|conversa de 15|marcado/i;
