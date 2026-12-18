import { getCurrentSession } from "@/lib/session";
import { NavLinks, type NavItem } from "@/components/admin/NavLinks";
import { isAiPaused } from "@/lib/aiSwitch";
import { getQuoteSettings } from "@/lib/quote/quoteSettings";

const NAV_ITEMS: Array<NavItem & { adminOnly: boolean }> = [
  { href: "/admin", label: "Painel", icon: "home", adminOnly: false },
  { href: "/admin/leads", label: "Leads & conversas", icon: "users", adminOnly: false },
  { href: "/admin/atividade", label: "O que a IA fez", icon: "pulse", adminOnly: false },
  { href: "/admin/agendados", label: "Follow-ups agendados", icon: "calendar", adminOnly: false },
  { href: "/admin/orcamentos", label: "Orçamentos da IA", icon: "quote", adminOnly: false },
  { href: "/admin/settings", label: "Configurações", icon: "settings", adminOnly: true },
  { href: "/admin/whatsapp-evolution", label: "Conexão WhatsApp", icon: "whatsapp", adminOnly: true },
  { href: "/admin/users", label: "Atendentes", icon: "team", adminOnly: true },
  { href: "/admin/api-keys", label: "Chaves de API", icon: "key", adminOnly: true },
  { href: "/admin/logs", label: "Logs", icon: "logs", adminOnly: true },
];

function Logo() {
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-700 text-base font-black text-white shadow-lg shadow-brand-600/40">
        F
      </div>
      <div className="leading-tight">
        <p className="text-[15px] font-bold tracking-tight text-white">
          Fast <span className="text-accent-400">EPS</span>
        </p>
        <p className="text-[11px] font-medium uppercase tracking-widest text-slate-400">CRM</p>
      </div>
    </div>
  );
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getCurrentSession();

  // Sem sessão só a tela de login é servida (o middleware bloqueia o resto).
  if (!session) return <>{children}</>;

  const [aiPaused, quoteSettings] = await Promise.all([isAiPaused(), getQuoteSettings()]);
  const items = NAV_ITEMS.filter((item) => !item.adminOnly || session.role === "ADMIN");
  const roleLabel = session.role === "ADMIN" ? "Administrador" : "Atendente";
  const initials = session.name
    .split(" ")
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

  return (
    <div className="min-h-screen md:flex">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col overflow-hidden bg-gradient-to-b from-navy-800 to-navy-950 md:flex">
        <div className="pointer-events-none absolute -left-16 -top-16 h-56 w-56 rounded-full bg-brand-600/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 -right-10 h-56 w-56 rounded-full bg-accent-500/15 blur-3xl" />
        <div className="relative border-b border-white/5 px-5 py-5">
          <Logo />
        </div>
        <div className="relative flex flex-1 flex-col"><NavLinks items={items} /></div>
        <div className="relative border-t border-white/5 p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-xs font-bold text-white">{initials || "?"}</div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-white">{session.name}</p>
              <p className="text-xs text-slate-400">{roleLabel}</p>
            </div>
          </div>
          <form action="/api/admin/auth/logout" method="POST" className="mt-3">
            <button type="submit" className="w-full rounded-lg px-3 py-2 text-left text-sm text-slate-400 transition hover:bg-white/5 hover:text-white">
              Sair
            </button>
          </form>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="bg-navy-900 md:hidden">
          <div className="flex items-center justify-between px-4 py-3">
            <Logo />
            <form action="/api/admin/auth/logout" method="POST">
              <button type="submit" className="text-sm text-slate-300">
                Sair
              </button>
            </form>
          </div>
          <div className="bg-white pt-3">
            <NavLinks items={items} orientation="horizontal" />
          </div>
        </header>
        <div className="sticky top-0 z-20 hidden items-center justify-between border-b border-white/60 bg-white/70 px-8 py-3 backdrop-blur-xl md:flex">
          <p className="text-sm text-slate-500">
            {new Date().toLocaleDateString("pt-BR", { timeZone: "America/Campo_Grande", weekday: "long", day: "2-digit", month: "long" })}
          </p>
          <div className="flex items-center gap-2">
            <span className={`chip ${aiPaused ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>
              <span className={`h-2 w-2 rounded-full ${aiPaused ? "bg-red-500" : "animate-pulse bg-emerald-500"}`} />
              {aiPaused ? "IA pausada" : "IA ligada"}
            </span>
            <span className={`chip ${quoteSettings.auto ? "bg-brand-50 text-brand-700" : "bg-slate-100 text-slate-500"}`}>
              Orçamento automático: {quoteSettings.auto ? "ligado" : "desligado"}
            </span>
            {quoteSettings.test && <span className="chip bg-amber-50 text-amber-700">🧪 Modo teste</span>}
          </div>
        </div>
        <div className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 md:px-8 md:py-8">{children}</div>
      </div>
    </div>
  );
}
