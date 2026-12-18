import Link from "next/link";
import { getCurrentSession } from "@/lib/session";
import { listScheduled, type ScheduledStatus } from "@/lib/followup/scheduled";

export const dynamic = "force-dynamic";

const STATUS: Record<ScheduledStatus, { label: string; chip: string }> = {
  PENDING: { label: "Agendado", chip: "bg-brand-50 text-brand-700" },
  SENT: { label: "Enviado", chip: "bg-emerald-50 text-emerald-700" },
  SKIPPED: { label: "Pulado (conversa já andou)", chip: "bg-amber-50 text-amber-700" },
  CANCELED: { label: "Cancelado", chip: "bg-slate-100 text-slate-500" },
  FAILED: { label: "Falhou", chip: "bg-red-50 text-red-700" },
};

const NOTICES: Record<string, string> = {
  enviado: "Follow-up enviado.",
  nao_enviado: "Não foi enviado: a IA achou que a conversa já andou (veja o motivo no item) ou houve falha.",
  dados_incompletos: "Preencha o lead, a data e a mensagem.",
  lead_nao_encontrado: "Não achei nenhum lead com esse nome ou telefone.",
  erro: "Deu erro. Veja os Logs.",
};

function localInput(date: Date): string {
  // Valor para <input type="datetime-local"> no horário de Campo Grande (UTC-4).
  return new Date(date.getTime() - 4 * 3_600_000).toISOString().slice(0, 16);
}

export default async function ScheduledPage({ searchParams }: { searchParams: { notice?: string } }) {
  const isAdmin = (await getCurrentSession())?.role === "ADMIN";
  const items = await listScheduled();
  const pendingNotApproved = items.filter((i) => i.status === "PENDING" && !i.approved).length;
  const raw = searchParams.notice ?? "";
  const notice = raw.startsWith("varios:") ? `Achei mais de um lead: ${raw.slice(7)}. Digite o telefone para escolher.` : raw.startsWith("seed:") ? `Alguns não foram criados: ${raw.slice(5)}` : NOTICES[raw];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Follow-ups agendados</h1>
          <p className="page-sub">Compromissos com data marcada. Só saem depois de aprovados e se a conversa não tiver andado: se o cliente já escreveu, a IA confere o contexto e pula.</p>
        </div>
        {isAdmin && (
          <div className="flex gap-2">
            <form action="/api/admin/scheduled-followups" method="POST">
              <input type="hidden" name="action" value="seed" />
              <button type="submit" className="btn-ghost">
                Criar os 3 de dezembro (Wilson, Acrísio, Alex)
              </button>
            </form>
            {pendingNotApproved > 0 && (
              <form action="/api/admin/scheduled-followups" method="POST">
                <input type="hidden" name="action" value="approve_all" />
                <button type="submit" className="btn-primary">
                  Aprovar todos ({pendingNotApproved})
                </button>
              </form>
            )}
          </div>
        )}
      </div>

      {notice && <p className="rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-800">{notice}</p>}
      <p className="text-xs text-slate-400">O envio acontece automaticamente na rotina diária, entre 8h e 9h (horário de Campo Grande), no dia marcado.</p>

      <div className="flex flex-col gap-3">
        {items.map((item) => {
          const st = STATUS[item.status];
          const editable = item.status === "PENDING" && isAdmin;
          return (
            <div key={item.id} className="card p-5">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`chip ${st.chip}`}>{st.label}</span>
                {item.status === "PENDING" && <span className={`chip ${item.approved ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{item.approved ? "Aprovado" : "Aguardando aprovação"}</span>}
                <Link href={`/admin/leads/${item.leadId}`} className="text-sm font-bold text-brand-700 hover:underline">
                  {item.leadName ?? item.leadPhone ?? "Lead"}
                </Link>
                <span className="text-xs text-slate-400">{item.leadPhone}</span>
                <span className="ml-auto text-xs font-semibold text-slate-500">
                  {item.sendAt.toLocaleString("pt-BR", { timeZone: "America/Campo_Grande", weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
              {editable ? (
                <form action="/api/admin/scheduled-followups" method="POST" className="mt-3 flex flex-col gap-2">
                  <input type="hidden" name="id" value={item.id} />
                  <textarea name="message" defaultValue={item.message} rows={3} className="select" />
                  <div className="flex flex-wrap items-center gap-2">
                    <input type="datetime-local" name="sendAt" defaultValue={localInput(item.sendAt)} className="select !w-56" />
                    <button type="submit" name="action" value="save" className="btn-ghost">
                      Salvar edição
                    </button>
                    {item.approved ? (
                      <button type="submit" name="action" value="unapprove" className="btn-ghost">
                        Tirar aprovação
                      </button>
                    ) : (
                      <button type="submit" name="action" value="approve" className="btn-primary">
                        Aprovar
                      </button>
                    )}
                    <button type="submit" name="action" value="send_now" className="btn-accent" title="Envia agora (a IA ainda confere o contexto se o cliente já escreveu)">
                      Enviar agora
                    </button>
                    <button type="submit" name="action" value="cancel" className="btn-ghost text-red-600">
                      Cancelar
                    </button>
                  </div>
                </form>
              ) : (
                <p className="mt-3 whitespace-pre-wrap text-sm text-slate-700">{item.message}</p>
              )}
              {item.reason && <p className="mt-2 text-xs text-slate-500">Motivo: {item.reason}</p>}
            </div>
          );
        })}
        {items.length === 0 && <p className="card p-8 text-center text-sm text-slate-400">Nenhum follow-up agendado. Use o botão acima ou o formulário abaixo.</p>}
      </div>

      {isAdmin && (
        <form action="/api/admin/scheduled-followups" method="POST" className="card flex flex-col gap-3 p-5">
          <input type="hidden" name="action" value="create" />
          <h2 className="text-sm font-bold text-slate-800">Agendar novo follow-up</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <input name="leadQuery" placeholder="Nome ou telefone do lead" className="select" required />
            <input type="datetime-local" name="sendAt" className="select" required />
          </div>
          <textarea name="message" rows={3} placeholder="Mensagem que a IA vai mandar nesse dia" className="select" required />
          <div>
            <button type="submit" className="btn-primary">
              Agendar (fica aguardando aprovação)
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
