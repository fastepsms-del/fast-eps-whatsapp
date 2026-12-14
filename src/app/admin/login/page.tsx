export default function AdminLoginPage({
  searchParams,
}: {
  searchParams: { next?: string; error?: string };
}) {
  const next = searchParams.next ?? "/admin";
  const hasError = searchParams.error === "1";

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-navy-900 via-navy-800 to-brand-900 p-4">
      <form
        action="/api/admin/auth/login"
        method="POST"
        className="w-full max-w-sm rounded-3xl bg-white p-8 shadow-2xl"
      >
        <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-700 text-lg font-black text-white shadow-lg shadow-brand-600/40">F</div>
        <h1 className="mb-1 text-2xl font-bold tracking-tight text-slate-900">
          Fast <span className="text-accent-500">EPS</span> CRM
        </h1>
        <p className="mb-4 text-sm text-slate-500">Entre com as credenciais administrativas.</p>

        {hasError && (
          <p className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">Usuário ou senha inválidos.</p>
        )}

        <input type="hidden" name="next" value={next} />

        <label className="mb-3 block text-sm">
          <span className="mb-1 block text-slate-600">Usuário</span>
          <input
            name="username"
            required
            autoFocus
            className="select"
          />
        </label>

        <label className="mb-4 block text-sm">
          <span className="mb-1 block text-slate-600">Senha</span>
          <input
            type="password"
            name="password"
            required
            className="select"
          />
        </label>

        <button
          type="submit"
          className="btn-primary w-full py-2.5"
        >
          Entrar
        </button>
      </form>
    </main>
  );
}
