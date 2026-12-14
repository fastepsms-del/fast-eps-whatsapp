export const STATUS_LABELS: Record<string, string> = {
  NOVO: "Novo",
  EM_ATENDIMENTO: "Em atendimento",
  INTERESSADO: "Interessado",
  AGUARDANDO_INFORMACOES: "Aguardando informações",
  ORCAMENTO_SOLICITADO: "Orçamento solicitado",
  ORCAMENTO_ENVIADO: "Orçamento enviado",
  NEGOCIACAO: "Negociação",
  AGUARDANDO_RESPOSTA: "Aguardando resposta",
  CONVERTIDO: "Convertido",
  PERDIDO: "Perdido",
  ATENDIMENTO_HUMANO: "Atendimento humano",
};

export const PRODUCT_LABELS: Record<string, string> = {
  INDEFINIDO: "A definir",
  MOLDURA_EPS: "Moldura em EPS",
  PAINEL_MONOLITICO: "Painel monolítico",
  OUTRO: "Outro",
};

export function StatusBadge({ status, handoff }: { status: string; handoff: boolean }) {
  if (handoff) {
    return <span className="chip bg-amber-100 text-amber-800"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" />Atendimento humano</span>;
  }
  return <span className="chip bg-slate-100 text-slate-700"><span className="h-1.5 w-1.5 rounded-full bg-slate-400" />{STATUS_LABELS[status] ?? status}</span>;
}

const TEMPERATURE_STYLES: Record<string, string> = {
  QUENTE: "bg-red-100 text-red-700",
  MORNO: "bg-amber-100 text-amber-700",
  FRIO: "bg-sky-100 text-sky-700",
  DESCONHECIDA: "bg-slate-100 text-slate-500",
};

export function TemperatureBadge({ temperature }: { temperature: string }) {
  const classes = TEMPERATURE_STYLES[temperature] ?? TEMPERATURE_STYLES.DESCONHECIDA;
  return <span className={`chip ${classes}`}>{temperature === "QUENTE" ? "🔥 " : ""}{temperature.charAt(0) + temperature.slice(1).toLowerCase()}</span>;
}

/** Etapa do processo — etiqueta manual da equipe, separada do status controlado pela IA. */
export const PIPELINE_STAGE_VALUES = [
  "SDR",
  "CLOSER",
  "ORCAMENTO_ENVIADO",
  "PAGAMENTO",
  "ENTREGA",
  "POS_VENDA",
] as const;

export const PIPELINE_STAGE_LABELS: Record<string, string> = {
  SDR: "Com o SDR",
  CLOSER: "Com o closer",
  ORCAMENTO_ENVIADO: "Orçamento enviado",
  PAGAMENTO: "Pagamento",
  ENTREGA: "Entrega",
  POS_VENDA: "Pós-venda",
};

const PIPELINE_STAGE_STYLES: Record<string, string> = {
  SDR: "bg-sky-100 text-sky-700",
  CLOSER: "bg-purple-100 text-purple-700",
  ORCAMENTO_ENVIADO: "bg-amber-100 text-amber-700",
  PAGAMENTO: "bg-emerald-100 text-emerald-700",
  ENTREGA: "bg-indigo-100 text-indigo-700",
  POS_VENDA: "bg-brand-100 text-brand-700",
};

export function PipelineStageBadge({ stage }: { stage: string | null }) {
  if (!stage) return null;
  const classes = PIPELINE_STAGE_STYLES[stage] ?? "bg-slate-100 text-slate-600";
  return <span className={`chip ${classes}`}>{PIPELINE_STAGE_LABELS[stage] ?? stage}</span>;
}

/** Nome de quem está atendendo manualmente agora, como uma etiqueta simples. */
export function AssigneeBadge({ name }: { name: string | null }) {
  if (!name) return null;
  return (
    <span className="chip bg-violet-100 text-violet-700">
      👤 {name}
    </span>
  );
}
