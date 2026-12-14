import {
  getDashboardKpis,
  getLeadStatusCounts,
  getProductInterestCounts,
  getTemperatureCounts,
  getMessagesPerDay,
  getSourceCounts,
  getCloserCounts,
} from "@/lib/analytics/dashboardStats";
import { listActivity } from "@/lib/activity/aiActivity";
import { ActivityList } from "@/components/admin/ActivityList";
import Link from "next/link";
import { getCurrentSession } from "@/lib/session";
import { getQuoteStats } from "@/lib/quote/quoteLog";
import { StatTile } from "@/components/charts/StatTile";
import { HorizontalBarChart } from "@/components/charts/HorizontalBarChart";
import { DualLineChart } from "@/components/charts/DualLineChart";

export const dynamic = "force-dynamic";

function weekOverWeekHint(current: number, previous: number): string {
  if (previous === 0) {
    return current > 0 ? "novo esta semana" : "sem variação";
  }
  const change = Math.round(((current - previous) / previous) * 100);
  if (change === 0) return "estável vs. semana anterior";
  return `${change > 0 ? "▲" : "▼"} ${Math.abs(change)}% vs. semana anterior`;
}

export default async function AdminDashboardPage() {
  const session = await getCurrentSession();
  const hour = Number(new Date().toLocaleString("pt-BR", { timeZone: "America/Campo_Grande", hour: "2-digit", hour12: false }));
  const greeting = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  const [kpis, statusCounts, productCounts, temperatureCounts, messagesPerDay, sourceCounts, closerCounts, quoteStats, recentActivity] = await Promise.all([
    getDashboardKpis(),
    getLeadStatusCounts(),
    getProductInterestCounts(),
    getTemperatureCounts(),
    getMessagesPerDay(14),
    getSourceCounts(),
    getCloserCounts(),
    getQuoteStats(),
    listActivity(8),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">
            {greeting}, {session?.name?.split(" ")[0] ?? "time"} 👋
          </h1>
          <p className="page-sub">Visão consolidada do funil de atendimento da Fast EPS.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/leads?respond=now" className="btn-accent">
            Responder agora
          </Link>
          <Link href="/admin/orcamentos" className="btn-ghost">
            Orçamentos da IA
          </Link>
          <Link href="/admin/atividade" className="btn-ghost">
            O que a IA fez
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatTile label="Leads totais" value={kpis.totalLeads} />
        <StatTile
          label="Novos (7 dias)"
          value={kpis.newLeadsThisWeek}
          hint={weekOverWeekHint(kpis.newLeadsThisWeek, kpis.newLeadsPreviousWeek)}
        />
        <StatTile label="Leads quentes" value={kpis.hotLeadsCount} tone={kpis.hotLeadsCount > 0 ? "good" : "default"} />
        <StatTile
          label="Aguardando humano"
          value={kpis.humanHandoffCount}
          tone={kpis.humanHandoffCount > 0 ? "warning" : "default"}
        />
        <StatTile label="Convertidos no mês" value={kpis.convertedThisMonth} tone="good" />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Pedidos de orçamento (IA)" value={quoteStats.requests} />
        <StatTile label="Orçamentos enviados" value={quoteStats.generated} tone="good" />
        <StatTile label="Orçamentos de teste" value={quoteStats.tests} />
        <StatTile label="Pessoas c/ pedido" value={quoteStats.people} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card p-4">
          <h2 className="mb-3 text-sm font-bold text-slate-800">Mensagens por dia (últimos 14 dias)</h2>
          <DualLineChart data={messagesPerDay} labelA="Recebidas" labelB="Enviadas" colorA="#2a78d6" colorB="#16a34a" />
        </div>
        <div className="card p-4">
          <h2 className="mb-3 text-sm font-bold text-slate-800">Leads por status</h2>
          <HorizontalBarChart data={statusCounts} color="#2a78d6" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card p-4">
          <h2 className="mb-3 text-sm font-bold text-slate-800">Interesse por produto</h2>
          <HorizontalBarChart data={productCounts} color="#16a34a" />
        </div>
        <div className="card p-4">
          <h2 className="mb-3 text-sm font-bold text-slate-800">Temperatura dos leads</h2>
          <HorizontalBarChart data={temperatureCounts} color="#1baf7a" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card p-4">
          <h2 className="mb-3 text-sm font-bold text-slate-800">De onde vêm os leads</h2>
          <HorizontalBarChart data={sourceCounts} color="#2670ff" />
        </div>
        <div className="card p-4">
          <h2 className="mb-3 text-sm font-bold text-slate-800">Leads por closer</h2>
          <HorizontalBarChart data={closerCounts} color="#16a34a" />
        </div>
      </div>

      <div className="card p-5">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-800">O que a IA fez (últimas ações)</h2>
          <Link href="/admin/atividade" className="text-xs font-semibold text-brand-600 hover:underline">
            Ver tudo →
          </Link>
        </div>
        <ActivityList rows={recentActivity} compact />
      </div>
    </div>
  );
}
