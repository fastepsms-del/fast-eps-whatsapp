import Link from "next/link";
import { listActivity } from "@/lib/activity/aiActivity";
import { ActivityList } from "@/components/admin/ActivityList";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";

const FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "Tudo" },
  { value: "ORCAMENTO_SOLICITADO", label: "Orçamentos lançados" },
  { value: "ORCAMENTO_TESTE", label: "Testes" },
  { value: "ORCAMENTO_ERRO", label: "Erros" },
  { value: "ORCAMENTO_FALTAM_DADOS", label: "Faltam dados" },
  { value: "ORCAMENTO_COMPLEXO", label: "Complexos" },
  { value: "TRANSFERIDO", label: "Transferências" },
  { value: "FOLLOWUP_AGENDADO", label: "Follow-ups agendados" },
  { value: "QUALIFICACAO", label: "Qualificações" },
  { value: "CADASTRO", label: "Cadastros" },
];

export default async function ActivityPage({ searchParams }: { searchParams: { tipo?: string } }) {
  const tipo = searchParams.tipo ?? "";
  const rows = await listActivity(150, tipo || undefined);
  return (
    <div className="flex flex-col gap-6">
      <AutoRefresh seconds={20} />
      <div>
        <h1 className="page-title">O que a IA fez</h1>
        <p className="page-sub">Linha do tempo das ações importantes: orçamentos lançados no sistema, erros, pedidos que faltam dados e transferências.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f.value}
            href={f.value ? `/admin/atividade?tipo=${f.value}` : "/admin/atividade"}
            className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${tipo === f.value ? "bg-navy-800 text-white shadow" : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300"}`}
          >
            {f.label}
          </Link>
        ))}
      </div>
      <div className="card px-5 py-2">
        <ActivityList rows={rows} />
      </div>
    </div>
  );
}
