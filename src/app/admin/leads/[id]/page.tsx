import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { LEAD_STATUS_VALUES, PRODUCT_INTEREST_VALUES } from "@/lib/ai/tools";
import {
  AssigneeBadge,
  PIPELINE_STAGE_LABELS,
  PIPELINE_STAGE_VALUES,
  PRODUCT_LABELS,
  PipelineStageBadge,
  STATUS_LABELS,
  StatusBadge,
  TemperatureBadge,
} from "@/components/StatusBadge";
import { LiveConversation } from "@/components/LiveConversation";
import { MediaSendForm } from "@/components/MediaSendForm";
import { CONVERSATION_MESSAGE_LIMIT, toClientMessage } from "@/lib/conversation/clientMessage";
import { MAX_MEDIA_BYTES } from "@/lib/conversation/mediaLimits";
import { quoteConfig } from "@/lib/quote/quoteApi";
import { listQuotesForLead } from "@/lib/quote/quoteLog";
import { CLOSER_BY_PRODUCT, SDR_NAME } from "@/lib/leads/leadService";
import { AudioRecorder } from "@/components/AudioRecorder";
import { getQualification } from "@/lib/qualification/qualificationStore";

const PRIORITY_STYLE: Record<string, string> = {
  QUENTE: "from-red-500 to-orange-500",
  MORNO: "from-amber-400 to-amber-500",
  PLANEJANDO: "from-sky-400 to-brand-500",
  PESQUISANDO: "from-slate-300 to-slate-400",
};

const SOURCE_LABELS: Record<string, string> = {
  DESCONHECIDA: "Não identificada",
  TRAFEGO_PAGO: "Tráfego pago (anúncio)",
  GOOGLE: "Google",
  INSTAGRAM: "Instagram",
  FACEBOOK: "Facebook",
  INDICACAO: "Indicação",
  ORGANICO: "Orgânico",
  OUTRO: "Outro",
};

export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  sem_arquivo: "Escolha um arquivo para enviar.",
  arquivo_grande: `Arquivo grande demais (máximo ${MAX_MEDIA_BYTES / (1024 * 1024)} MB).`,
  falha_envio: "Não foi possível enviar o arquivo.",
  ia_respondeu: "Atendimento automático reativado e a IA já respondeu o cliente que estava aguardando.",
  ia_em_atendimento_humano: "Este lead está em atendimento humano. Reative o atendimento automático primeiro.",
  nada_pendente: "Não há mensagem do cliente aguardando resposta.",
  fora_da_janela: "Passou de 24 horas desde a última mensagem do cliente; a Meta não permite resposta livre.",
  ia_indisponivel: "A IA não conseguiu gerar a resposta agora (modelo sobrecarregado ou resposta vazia). A mensagem continua pendente; tente de novo em alguns instantes.",
  ia_respondeu_agora: "A IA respondeu o cliente. A mensagem aparece na conversa.",
  orcamento_enviado: "Orçamento solicitado ao sistema e enviado ao cliente.",
  orcamento_nao_enviado: "A IA não enviou o orçamento: faltou algum dado (ela perguntou ao cliente) ou o pedido não é simples e foi para a equipe. Veja a conversa.",
  ligacao_registrada: "Ligação registrada na conversa (nota interna).",
  followup_enviado: "Follow-up enviado ao cliente.",
  followup_nao_vale: "A IA achou que não vale insistir agora (cliente já fechou, recusou ou a equipe está combinando algo). Nada foi enviado.",
  orcamento_teste_ok: "Orçamento de teste gerado. O link está na nota interna da conversa (o cliente não recebeu nada).",
  orcamento_teste_sem: "A IA não gerou o orçamento de teste (faltou dado ou pedido complexo). Veja a nota interna na conversa.",
  orcamento_indisponivel: "Integração de orçamento não está configurada.",
  ia_pausada: "Atendimento reativado, mas a IA está pausada no painel, então ela ainda não respondeu.",
};

export default async function LeadDetailPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { notice?: string; detail?: string };
}) {
  const lead = await prisma.lead.findUnique({ where: { id: params.id } });
  if (!lead) notFound();

  const recentMessages = await prisma.message.findMany({
    where: { leadId: lead.id },
    orderBy: { createdAt: "desc" },
    take: CONVERSATION_MESSAGE_LIMIT,
  });
  const messages = recentMessages.reverse().map(toClientMessage);
  const awaitingReply = !lead.humanHandoff && recentMessages.find((m) => m.type !== "SYSTEM")?.direction === "INBOUND";
  const notice = searchParams.notice ? NOTICES[searchParams.notice] : undefined;

  const displayName = lead.name ?? lead.profileName ?? lead.phone;
  const initials = displayName
    .split(" ")
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

  const quotes = await listQuotesForLead(lead.id);
  const qualification = await getQualification(lead.id);
  const suggestedCloser = CLOSER_BY_PRODUCT[lead.productInterest];
  const quotesOn = quoteConfig() !== null;
  const goodNotices = ["followup_enviado", "ligacao_registrada", "ia_respondeu", "ia_respondeu_agora", "orcamento_enviado", "orcamento_teste_ok"];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <Link href="/admin/leads" className="mb-3 inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-brand-600">
          ← Voltar para leads
        </Link>
        <div className="card mb-4 flex items-center gap-4 p-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-400 to-brand-700 text-sm font-bold text-white shadow-md shadow-brand-600/30">
            {initials || "?"}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-bold text-slate-900">{displayName}</h1>
            <p className="text-xs text-slate-400">{lead.phone}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <StatusBadge status={lead.status} handoff={lead.humanHandoff} />
              <TemperatureBadge temperature={lead.temperature} />
              <PipelineStageBadge stage={lead.pipelineStage} />
              <AssigneeBadge name={lead.assignedToName} />
            </div>
          </div>
        </div>

        {notice && (
          <p className={`mb-3 rounded-xl px-4 py-2.5 text-sm ${goodNotices.includes(searchParams.notice ?? "") ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>
            {notice}
            {searchParams.notice === "falha_envio" && searchParams.detail ? ` (${searchParams.detail})` : ""}
          </p>
        )}

        <LiveConversation leadId={lead.id} initialMessages={messages} />

        <div className="card mt-3 flex flex-col gap-3 p-4">
          <form action={`/api/admin/leads/${lead.id}/send`} method="POST" className="flex gap-2">
            <input name="message" required placeholder="Responder manualmente ao cliente..." className="select flex-1" />
            <button type="submit" className="btn-primary">
              Enviar
            </button>
          </form>
          <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
            <MediaSendForm leadId={lead.id} />
            <AudioRecorder leadId={lead.id} />
          </div>
          {!lead.humanHandoff && (
            <p className="text-xs text-slate-400">
              Enviar aqui pausa a IA neste lead: só o humano responde até alguém clicar em &quot;Reativar atendimento automático&quot;.
            </p>
          )}
        </div>

        <div className="card mt-3 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-800">⚡ Ações da IA</h2>
            <span className="text-xs text-slate-400">{awaitingReply ? "O cliente está aguardando resposta." : "A IA lê a conversa e decide o próximo passo."}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <form action={`/api/admin/leads/${lead.id}/reply-now`} method="POST">
              <button type="submit" className={awaitingReply ? "btn-accent" : "btn-ghost"}>
                {awaitingReply ? "IA responder agora" : "IA responder de novo"}
              </button>
            </form>
            <form action={`/api/admin/leads/${lead.id}/followup-now`} method="POST">
              <button type="submit" className="btn-ghost" title="A IA lê a conversa e manda o follow-up de orçamento agora (use se a rotina não mandou ou para testar)">
                IA fazer follow-up de orçamento
              </button>
            </form>
            {quotesOn && (
              <>
                <form action={`/api/admin/leads/${lead.id}/send-quote`} method="POST">
                  <input type="hidden" name="mode" value="real" />
                  <button type="submit" className="btn-primary" title="A IA monta o pedido, o sistema calcula e o link vai para o cliente">
                    Enviar orçamento ao cliente
                  </button>
                </form>
                <form action={`/api/admin/leads/${lead.id}/send-quote`} method="POST">
                  <input type="hidden" name="mode" value="test" />
                  <button type="submit" className="btn-ghost" title="Gera o orçamento mas NÃO envia ao cliente: o link fica numa nota interna aqui na conversa">
                    🧪 Gerar orçamento de teste (interno)
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-4">
        <div className="card p-5">
          <h2 className="mb-3 text-sm font-bold text-slate-800">Resumo do atendimento</h2>
          {!qualification ? (
            <p className="text-sm text-slate-400">O resumo aparece depois que a IA avalia a conversa.</p>
          ) : (
            <div className="space-y-3 text-sm">
              <p className="font-medium text-slate-800">{qualification.shortSummary ?? qualification.summary ?? "—"}</p>
              <div className="flex flex-wrap gap-1.5">
                <span
                  className={`chip ${qualification.callStatus === "SIM" ? "bg-emerald-50 text-emerald-700" : qualification.callStatus === "NAO" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"}`}
                >
                  📞 Ligação: {qualification.callStatus === "SIM" ? "aceitou" : qualification.callStatus === "NAO" ? "não aceitou" : "pendente"}
                </span>
                {qualification.callPeriod && <span className="chip bg-slate-100 text-slate-700">🕐 {qualification.callPeriod}</span>}
                <span className="chip bg-slate-100 text-slate-700">{qualification.priority.charAt(0) + qualification.priority.slice(1).toLowerCase()} · {qualification.score}/10</span>
              </div>
              {qualification.callStatus === "NAO" && qualification.callReason && <p className="text-xs text-slate-500">Motivo: {qualification.callReason}</p>}
              {qualification.nextAction && <p className="text-xs text-slate-500">Próxima ação: {qualification.nextAction}</p>}
            </div>
          )}
        </div>

        <div className="card p-5">
          <h2 className="mb-3 text-sm font-bold text-slate-800">Equipe neste lead</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-slate-500">SDR</dt>
              <dd className="flex items-center gap-1.5">
                <span className="rounded-full bg-sky-100 px-2.5 py-1 text-xs font-semibold text-sky-700">{SDR_NAME}</span>
                <span className="rounded-full bg-emerald-100 px-2 py-1 text-[10px] font-bold uppercase text-emerald-700" title="O cadastro e o primeiro atendimento são feitos pelo bot (IA)">🤖 bot</span>
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-500">Closer</dt>
              <dd className="rounded-full bg-violet-100 px-2.5 py-1 text-xs font-semibold text-violet-700">
                {lead.assignedToName ?? suggestedCloser ?? "a definir"}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-slate-400">Molduras vão para o Tony Wesley; painel monolítico e sistema construtivo, para o Gilmar Franco Martins.</p>
        </div>

        <div className="card p-5">
          <h2 className="mb-3 flex items-center justify-between text-sm font-bold text-slate-800">
            Qualificação
            {qualification && <span className="text-xs font-semibold text-slate-400">{qualification.updatedAt.toLocaleString("pt-BR", { timeZone: "America/Campo_Grande", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>}
          </h2>
          {!qualification ? (
            <p className="text-sm text-slate-400">A IA ainda não avaliou este lead. A nota aparece conforme a conversa revela prazo, decisão e verba.</p>
          ) : (
            <div className="space-y-3 text-sm">
              <div>
                <div className="mb-1 flex items-end justify-between">
                  <span className="font-bold text-slate-900">{qualification.priority.charAt(0) + qualification.priority.slice(1).toLowerCase()}</span>
                  <span className="text-lg font-bold text-slate-900">
                    {qualification.score}
                    <span className="text-xs font-semibold text-slate-400">/10</span>
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className={`h-full rounded-full bg-gradient-to-r ${PRIORITY_STYLE[qualification.priority] ?? ""}`} style={{ width: `${qualification.score * 10}%` }} />
                </div>
              </div>
              {qualification.summary && <p className="text-slate-600">{qualification.summary}</p>}
              <dl className="grid grid-cols-[88px_1fr] gap-x-2 gap-y-1.5 text-xs">
                {[
                  ["Prazo", qualification.deadline],
                  ["Etapa", qualification.stage],
                  ["Verba", qualification.budget],
                  ["Decisão", qualification.decision],
                  ["Cotação", qualification.quotes],
                  ["Retomar em", qualification.resumeDate],
                ].map(([label, value]) => (
                  <div key={label} className="contents">
                    <dt className="font-semibold text-slate-400">{label}</dt>
                    <dd className={value && !/não perguntado/i.test(value) ? "text-slate-700" : "text-slate-400"}>{value ?? "não perguntado"}</dd>
                  </div>
                ))}
              </dl>
              {qualification.nextAction && (
                <p className="rounded-xl bg-brand-50 px-3 py-2 text-xs text-brand-800">
                  <span className="font-bold">Próxima ação:</span> {qualification.nextAction}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="card p-5">
          <h2 className="mb-3 text-sm font-bold text-slate-800">Ligação</h2>
          <div className="flex flex-wrap gap-2">
            <a href={`tel:+${lead.phone.replace(/\D/g, "")}`} className="btn-primary">
              📞 Ligar agora
            </a>
            <a href={`https://wa.me/${lead.phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer" className="btn-ghost">
              Abrir no WhatsApp
            </a>
          </div>
          <form action={`/api/admin/leads/${lead.id}/call-log`} method="POST" className="mt-3 flex flex-col gap-2 text-sm">
            <select name="result" className="select" defaultValue="ATENDEU">
              <option value="ATENDEU">Atendeu</option>
              <option value="NAO_ATENDEU">Não atendeu</option>
              <option value="CAIXA_POSTAL">Caixa postal</option>
              <option value="RETORNAR">Pediu para retornar</option>
              <option value="NUMERO_ERRADO">Número errado</option>
            </select>
            <input name="note" placeholder="O que foi falado (opcional)" className="select" />
            <button type="submit" className="btn-ghost">
              Registrar ligação
            </button>
          </form>
        </div>

        <div className="card p-5">
          <h2 className="mb-3 text-sm font-bold text-slate-800">Orçamentos da IA</h2>
          {quotes.length === 0 ? (
            <p className="text-sm text-slate-400">Nenhum orçamento solicitado ainda.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {quotes.map((q) => (
                <li key={q.id} className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${q.test ? "bg-amber-100 text-amber-700" : q.ok ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}>
                      {q.test ? "teste" : q.ok ? "enviado" : "falhou"}
                    </span>
                    <span className="text-[10px] text-slate-400">{q.createdAt.toLocaleString("pt-BR", { timeZone: "America/Campo_Grande" })}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">{q.summary}</p>
                  {q.url && (
                    <a href={q.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs font-semibold text-brand-600 hover:underline">
                      Abrir orçamento →
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card p-5">
          <h2 className="mb-3 text-sm font-bold text-slate-800">Dados do lead</h2>
          <form action={`/api/admin/leads/${lead.id}/update`} method="POST" className="flex flex-col gap-3 text-sm">
            <LabeledInput label="Nome" name="name" defaultValue={lead.name ?? ""} />
            <LabeledInput label="Cidade" name="city" defaultValue={lead.city ?? ""} />
            <LabeledSelect label="Produto" name="productInterest" defaultValue={lead.productInterest} options={[...PRODUCT_INTEREST_VALUES]} labels={PRODUCT_LABELS} />
            <LabeledSelect label="Status" name="status" defaultValue={lead.status} options={[...LEAD_STATUS_VALUES]} labels={STATUS_LABELS} />
            <LabeledInput label="Quantidade" name="quantity" defaultValue={lead.quantity ?? ""} />
            <LabeledInput label="Medidas" name="measurements" defaultValue={lead.measurements ?? ""} />
            <LabeledInput label="Previsão da obra" name="desiredDate" defaultValue={lead.desiredDate ?? ""} />
            <LabeledInput label="Closer / atendido por" name="assignedToName" defaultValue={lead.assignedToName ?? ""} />
            <LabeledSelect
              label="Etapa do processo"
              name="pipelineStage"
              defaultValue={lead.pipelineStage ?? ""}
              options={[...PIPELINE_STAGE_VALUES]}
              labels={PIPELINE_STAGE_LABELS}
              includeBlank
            />
            <label className="flex items-center gap-2">
              <input type="checkbox" name="followUpPaused" value="1" defaultChecked={lead.followUpPaused} />
              Pausar follow-up automático
            </label>
            <textarea name="notes" defaultValue={lead.notes ?? ""} placeholder="Observações internas" className="select" rows={3} />
            <button type="submit" className="btn-primary w-full">
              Salvar
            </button>
          </form>
        </div>

        <div className="card p-5 text-sm text-slate-600">
          <h2 className="mb-2 text-sm font-bold text-slate-800">Origem &amp; qualificação</h2>
          <p>Origem: {SOURCE_LABELS[lead.source] ?? lead.source}</p>
          <p>Temperatura: {lead.temperature}</p>
          <p>Possui projeto: {lead.hasProject === null ? "não informado" : lead.hasProject ? "sim" : "não"}</p>
          <p>Já enviou foto: {lead.hasPhoto ? "sim" : "não"}</p>
          <p>Quer orçamento: {lead.wantsQuote ? "sim" : "não confirmado"}</p>
        </div>

        {lead.humanHandoff ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">
            <p className="mb-2 font-semibold">Motivo da transferência</p>
            <p className="mb-3">{lead.humanHandoffReason ?? "—"} ({lead.humanHandoffCategory ?? "—"})</p>
            <form action={`/api/admin/leads/${lead.id}/reactivate`} method="POST">
              <button type="submit" className="btn-accent w-full">
                Reativar atendimento automático
              </button>
            </form>
          </div>
        ) : (
          <form action={`/api/admin/leads/${lead.id}/handoff`} method="POST" className="card p-4">
            <button type="submit" className="btn-ghost w-full border-amber-300 text-amber-700 hover:bg-amber-50">
              Transferir para atendimento humano
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function LabeledInput({ label, name, defaultValue }: { label: string; name: string; defaultValue: string }) {
  return (
    <label className="flex flex-col">
      <span className="mb-1 text-slate-500">{label}</span>
      <input name={name} defaultValue={defaultValue} className="select" />
    </label>
  );
}

function LabeledSelect({
  label,
  name,
  defaultValue,
  options,
  labels,
  includeBlank,
}: {
  label: string;
  name: string;
  defaultValue: string;
  options: string[];
  labels?: Record<string, string>;
  includeBlank?: boolean;
}) {
  return (
    <label className="flex flex-col">
      <span className="mb-1 text-slate-500">{label}</span>
      <select name={name} defaultValue={defaultValue} className="select">
        {includeBlank && <option value="">—</option>}
        {options.map((o) => (
          <option key={o} value={o}>
            {labels?.[o] ?? o}
          </option>
        ))}
      </select>
    </label>
  );
}
