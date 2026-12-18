import Link from "next/link";
import type { ActivityRow } from "@/lib/activity/aiActivity";

const KIND_STYLE: Record<string, { label: string; dot: string; chip: string }> = {
  ORCAMENTO_SOLICITADO: { label: "Orçamento lançado", dot: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-700" },
  ORCAMENTO_TESTE: { label: "Orçamento de teste", dot: "bg-amber-500", chip: "bg-amber-50 text-amber-700" },
  ORCAMENTO_ERRO: { label: "Erro", dot: "bg-red-500", chip: "bg-red-50 text-red-700" },
  ORCAMENTO_FALTAM_DADOS: { label: "Faltam dados", dot: "bg-orange-500", chip: "bg-orange-50 text-orange-700" },
  ORCAMENTO_COMPLEXO: { label: "Pedido complexo", dot: "bg-violet-500", chip: "bg-violet-50 text-violet-700" },
  TRANSFERIDO: { label: "Passou p/ equipe", dot: "bg-sky-500", chip: "bg-sky-50 text-sky-700" },
  FOLLOWUP_AGENDADO: { label: "Follow-up agendado", dot: "bg-teal-500", chip: "bg-teal-50 text-teal-700" },
  QUALIFICACAO: { label: "Qualificação", dot: "bg-fuchsia-500", chip: "bg-fuchsia-50 text-fuchsia-700" },
  CADASTRO: { label: "Cadastro", dot: "bg-brand-500", chip: "bg-brand-50 text-brand-700" },
};

export function ActivityList({ rows, compact }: { rows: ActivityRow[]; compact?: boolean }) {
  if (rows.length === 0) return <p className="px-2 py-8 text-center text-sm text-slate-400">Nada registrado ainda. As próximas ações da IA aparecem aqui.</p>;
  return (
    <ol className="relative space-y-0">
      {rows.map((row) => {
        const style = KIND_STYLE[row.kind] ?? { label: row.kind, dot: "bg-slate-400", chip: "bg-slate-100 text-slate-600" };
        return (
          <li key={row.id} className="relative flex gap-4 border-b border-slate-100 py-3.5 last:border-0">
            <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ring-4 ring-white ${row.ok ? style.dot : "bg-red-500"}`} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${style.chip}`}>{style.label}</span>
                <span className="text-xs text-slate-400">{row.createdAt.toLocaleString("pt-BR", { timeZone: "America/Campo_Grande" })}</span>
                {row.leadId && (
                  <Link href={`/admin/leads/${row.leadId}`} className="text-xs font-semibold text-brand-600 hover:underline">
                    {row.leadName ?? row.leadPhone ?? "Ver conversa"} →
                  </Link>
                )}
              </div>
              <p className="mt-1 text-sm font-semibold text-slate-800">{row.title}</p>
              {!compact && row.detail && <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-500">{row.detail}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
