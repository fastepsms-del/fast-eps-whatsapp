import { getCurrentSession } from "@/lib/session";
import { NavLinks, type NavItem } from "@/components/admin/NavLinks";

const NAV_ITEMS: Array<NavItem & { adminOnly: boolean }> = [
  { href: "/admin", label: "Painel", icon: "home", adminOnly: false },
  { href: "/admin/leads", label: "Leads & conversas", icon: "users", adminOnly: false },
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
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-gradient-to-b from-navy-800 to-navy-950 md:flex">
        <div className="border-b border-white/5 px-5 py-5">
          <Logo />
        </div>
        <NavLinks items={items} />
        <div className="border-t border-white/5 p-4">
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
        <div className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 md:px-8 md:py-8">{children}</div>
      </div>
    </div>
  );
}
