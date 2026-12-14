import Link from "next/link";
import { getCurrentSession } from "@/lib/session";
import { quoteConfig } from "@/lib/quote/quoteApi";
import { getQuoteSettings } from "@/lib/quote/quoteSettings";
import { getQuoteStats, listQuoteRequests } from "@/lib/quote/quoteLog";
import { StatTile } from "@/components/charts/StatTile";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";

function Switch({ name, on, label, help, disabled }: { name: "auto" | "test"; on: boolean; label: string; help: string; disabled?: boolean }) {
  return (
    <form action="/api/admin/quote-settings" method="POST" className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200/70 bg-white p-5 shadow-card">
      <div>
        <p className="font-semibold text-slate-900">{label}</p>
        <p className="mt-0.5 text-sm text-slate-500">{help}</p>
      </div>
      <input type="hidden" name={name} value={on ? "0" : "1"} />
      <button
        type="submit"
        disabled={disabled}
        aria-pressed={on}
        className={`relative h-8 w-14 shrink-0 rounded-full transition disabled:opacity-40 ${on ? (name === "test" ? "bg-amber-500" : "bg-emerald-500") : "bg-slate-300"}`}
      >
        <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? "left-7" : "left-1"}`} />
        <span className="sr-only">{on ? "Desligar" : "Ligar"}</span>
      </button>
    </form>
  );
}

export default async function QuotesPage() {
  const isAdmin = (await getCurrentSession())?.role === "ADMIN";
  const [settings, stats, rows] = await Promise.all([getQuoteSettings(), getQuoteStats(), listQuoteRequests(100)]);
  const configured = quoteConfig() !== null;

  return (
    <div className="flex flex-col gap-6">
      <AutoRefresh seconds={20} />
      <div>
        <h1 className="page-title">Orçamentos da IA</h1>
        <p className="page-sub">A IA envia o pedido ao sistema de orçamentos; o sistema calcula. Aqui você liga, testa e acompanha tudo.</p>
      </div>

      {!configured && (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">Integração com o sistema de orçamentos não configurada (faltam as variáveis ORCAMENTO_API_URL e ORCAMENTO_API_KEY).</p>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Switch
          name="auto"
          on={settings.auto}
          disabled={!isAdmin || !configured}
          label="IA envia orçamentos sozinha"
          help={settings.auto ? "LIGADO: para clientes novos, quando o pedido é simples, a IA lança no sistema." : "Desligado: a IA só envia orçamento quando você clica no botão do lead."}
        />
        <Switch
          name="test"
          on={settings.test}
          disabled={!isAdmin || !configured}
          label="Modo teste (link interno)"
          help={settings.test ? "LIGADO: a IA gera o orçamento, mas o link NÃO vai ao cliente; fica numa nota interna na conversa." : "Desligado: o link do orçamento vai direto para o cliente."}
        />
      </div>
      {settings.test && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
          🧪 Modo teste ligado: nenhum cliente recebe link de orçamento. Confira cada um aqui embaixo e desligue quando estiver aprovado.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile label="Pessoas atendidas c/ pedido" value={stats.people} />
        <StatTile label="Pedidos à API" value={stats.requests} />
        <StatTile label="Orçamentos enviados" value={stats.generated} tone="good" />
        <StatTile label="Orçamentos de teste" value={stats.tests} tone={stats.tests > 0 ? "warning" : "default"} />
        <StatTile label="Falhas" value={stats.failed} tone={stats.failed > 0 ? "warning" : "default"} />
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Quando</th>
              <th className="px-4 py-3">Cliente</th>
              <th className="px-4 py-3">Pedido</th>
              <th className="px-4 py-3">Tipo</th>
              <th className="px-4 py-3">Orçamento</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((q) => (
              <tr key={q.id} className="border-t border-slate-100 hover:bg-slate-50/70">
                <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{q.createdAt.toLocaleString("pt-BR", { timeZone: "America/Campo_Grande" })}</td>
                <td className="px-4 py-3">
                  <Link href={`/admin/leads/${q.leadId}`} className="font-medium text-brand-700 hover:underline">
                    {q.leadName ?? q.leadPhone ?? "Cliente"}
                  </Link>
                  <div className="text-xs text-slate-400">{q.leadPhone}</div>
                </td>
                <td className="max-w-[320px] px-4 py-3 text-xs text-slate-600">{q.summary ?? "—"}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full px-2 py-1 text-xs font-semibold ${q.test ? "bg-amber-100 text-amber-700" : q.ok ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}>
                    {q.test ? "Teste" : q.ok ? "Enviado" : "Falhou"}
                  </span>
                </td>
                <td className="px-4 py-3">
                  {q.url ? (
                    <a href={q.url} target="_blank" rel="noreferrer" className="font-semibold text-brand-600 hover:underline">
                      Abrir link →
                    </a>
                  ) : (
                    <span className="text-xs text-red-500">{q.error ?? "—"}</span>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                  Nenhum pedido de orçamento ainda.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
