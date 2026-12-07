"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */

import { useCallback, useEffect, useRef, useState } from "react";

interface StatusResponse {
  configured: boolean;
  provider?: string;
  serverUp?: boolean;
  instanceFound?: boolean;
  connected?: boolean;
  stateName?: string | null;
  qr?: { base64?: string; pairingCode?: string | null } | null;
  webhook?: { ok: boolean; history: boolean; detail: string } | null;
  lastInboundAt?: string | null;
  lastEventAt?: string | null;
  error?: string;
}

const QR_LIFETIME_MS = 55_000;

function ago(iso: string | null | undefined, now: number): string {
  if (!iso) return "nunca";
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return "agora há pouco";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `há ${hours} h`;
  return `há ${Math.round(hours / 24)} dias`;
}

function Badge({ tone, children }: { tone: "green" | "amber" | "red" | "slate"; children: React.ReactNode }) {
  const styles = {
    green: "bg-emerald-50 text-emerald-700 border-emerald-200",
    amber: "bg-amber-50 text-amber-800 border-amber-200",
    red: "bg-red-50 text-red-700 border-red-200",
    slate: "bg-slate-50 text-slate-600 border-slate-200",
  }[tone];
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles}`}>{children}</span>;
}

export default function WhatsAppEvolutionPage() {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [working, setWorking] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [details, setDetails] = useState<unknown>(null);
  const [importLog, setImportLog] = useState("");
  const [pairingNumber, setPairingNumber] = useState("");

  const qrAt = useRef(0);
  const busy = useRef(false); // durante uma ação, a consulta automática fica parada

  const refresh = useCallback(async (number?: string) => {
    try {
      // Com QR/código recém-gerado na tela, só confere o estado: pedir outro QR a cada poucos segundos o invalida.
      const fresh = !number && Date.now() - qrAt.current < QR_LIFETIME_MS;
      const params = new URLSearchParams();
      if (fresh) params.set("peek", "1");
      if (number) params.set("number", number);
      const response = await fetch(`/api/admin/evolution/status?${params.toString()}`, { cache: "no-store" });
      const json: StatusResponse = await response.json();
      if (busy.current) return;
      if (json.qr?.base64 || json.qr?.pairingCode) qrAt.current = Date.now();
      const keepQr = Date.now() - qrAt.current < QR_LIFETIME_MS && !json.connected && !json.qr?.base64 && !json.qr?.pairingCode;
      setStatus((previous) => (keepQr ? { ...json, qr: previous?.qr } : json));
    } catch (error) {
      setStatus((previous) => ({ ...(previous ?? { configured: true }), serverUp: false, error: String(error) }));
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(() => {
      if (!busy.current) refresh();
    }, 8000);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(timer);
      clearInterval(clock);
    };
  }, [refresh]);

  async function post(path: string, body?: unknown): Promise<any> {
    const response = await fetch(path, {
      method: "POST",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    return response.json();
  }

  async function run(name: string, action: () => Promise<void>) {
    setWorking(name);
    setMessage(null);
    busy.current = true;
    try {
      await action();
    } catch (error) {
      setMessage({ tone: "error", text: `Falhou: ${String(error)}` });
    } finally {
      busy.current = false;
      setWorking(null);
    }
  }

  /** Um clique: confere o webhook/histórico no Evolution e gera o QR. */
  function connectAll() {
    if (!window.confirm("Isso prepara o Evolution e gera um QR novo. Se o número estiver conectado, ele será desconectado. Continuar?")) return;
    run("connect", async () => {
      const setup = await post("/api/admin/evolution/setup");
      const reset = await post("/api/admin/evolution/reset");
      setDetails({ setup, reset: { ...reset, qr: reset.qr ? "(QR)" : null } });
      if (reset.qr?.base64) {
        qrAt.current = Date.now();
        setStatus((previous) => ({ ...(previous ?? { configured: true }), configured: true, serverUp: true, connected: false, instanceFound: true, qr: reset.qr }));
        setMessage({ tone: "ok", text: "QR pronto. Leia agora no celular (vale cerca de 1 minuto)." });
      } else {
        busy.current = false;
        await refresh();
        setMessage({ tone: "error", text: "O Evolution não devolveu o QR. Veja os detalhes abaixo ou tente o código de pareamento." });
      }
    });
  }

  function importHistory() {
    run("import", async () => {
      setImportLog("Importando...");
      // Importa as mensagens recentes (últimos 3 dias) página por página, da mais nova para a mais antiga.
      let page = 1;
      let messages = 0;
      let leads = 0;
      let fetched = 0;
      let conversations = 0;
      for (let guard = 0; guard < 200; guard += 1) {
        // O Evolution pode demorar (ou o banco dele estar "acordando"): tenta a mesma página até 4 vezes antes de desistir.
        let json: any = null;
        for (let attempt = 1; attempt <= 4; attempt += 1) {
          setImportLog(`Página ${page}${attempt > 1 ? ` (tentativa ${attempt} de 4, o Evolution está lento)` : ""}: ${messages} mensagens importadas até agora...`);
          try {
            json = await post("/api/admin/evolution/import-recent", { page });
          } catch (error) {
            json = { ok: false, error: String(error) };
          }
          if (json.ok) break;
          await new Promise((resolve) => setTimeout(resolve, 3000));
        }
        if (!json?.ok) {
          setImportLog(`Erro na página ${page} depois de 4 tentativas: ${json?.error ?? "falha"}. ${messages} mensagens já importadas; clique de novo para continuar.`);
          return;
        }
        fetched += json.fetched;
        messages += json.messages;
        leads += json.newLeads;
        conversations += json.conversations;
        page = json.next;
        setImportLog(`Página ${json.page}: ${fetched} mensagens lidas, ${messages} novas no painel, ${leads} contatos novos...`);
        if (json.done) {
          setImportLog(
            fetched === 0
              ? "O Evolution não devolveu nenhuma mensagem. Ele ainda não guardou o histórico: confira as variáveis DATABASE_SAVE_* no servidor e refaça o pareamento."
              : `Pronto: ${fetched} mensagens lidas, ${messages} novas no painel e ${leads} contatos novos. Se o número de contatos for baixo, veja /admin/logs.`,
          );
          return;
        }
      }
    });
  }

  const qrSecondsLeft = Math.max(0, Math.round((QR_LIFETIME_MS - (now - qrAt.current)) / 1000));
  const showingQr = Boolean(status?.qr?.base64) && !status?.connected;
  const serverDown = status?.configured && status.serverUp === false;
  const webhook = status?.webhook;

  let headline: { tone: "green" | "amber" | "red" | "slate"; text: string; hint: string };
  if (!status) headline = { tone: "slate", text: "Verificando...", hint: "" };
  else if (!status.configured) headline = { tone: "red", text: "Evolution não configurado", hint: "Faltam EVOLUTION_API_URL, EVOLUTION_API_KEY ou EVOLUTION_INSTANCE no Vercel." };
  else if (serverDown) headline = { tone: "red", text: "Servidor do Evolution fora do ar", hint: "O painel não conseguiu falar com o servidor (Northflank). Ele pode estar reiniciando; se persistir, reinicie o serviço no Northflank." };
  else if (status.connected) headline = { tone: "green", text: "WhatsApp conectado", hint: "O número está ligado e recebendo mensagens." };
  else if (status.instanceFound === false) headline = { tone: "amber", text: "Instância ainda não criada", hint: "Clique em “Conectar WhatsApp” para criá-la e gerar o QR." };
  else headline = { tone: "amber", text: "WhatsApp desconectado", hint: "Clique em “Conectar WhatsApp” e leia o QR no celular." };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-slate-800">Conexão do WhatsApp</h1>
        <p className="text-sm text-slate-500">Provedor ativo: <strong>{status?.provider ?? "..."}</strong></p>
      </div>

      {/* Situação */}
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between gap-3">
          <Badge tone={headline.tone}>{headline.text}</Badge>
          <button onClick={() => refresh()} className="text-xs text-slate-500 underline hover:text-slate-700">Atualizar</button>
        </div>
        {headline.hint && <p className="mt-2 text-sm text-slate-600">{headline.hint}</p>}

        {status?.configured && status.serverUp !== false && (
          <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-xs text-slate-500 sm:grid-cols-2">
            <div className="flex justify-between"><dt>Estado no Evolution</dt><dd className="font-medium text-slate-700">{status.stateName ?? "—"}</dd></div>
            <div className="flex justify-between">
              <dt>Webhook do painel</dt>
              <dd className={`font-medium ${webhook?.ok ? "text-emerald-700" : "text-red-600"}`}>{webhook ? (webhook.ok ? "ok" : `problema${webhook.detail ? `: ${webhook.detail}` : ""}`) : "—"}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Histórico automático</dt>
              <dd className={`font-medium ${webhook?.history ? "text-emerald-700" : "text-amber-700"}`}>{webhook ? (webhook.history ? "ligado" : "desligado") : "—"}</dd>
            </div>
            <div className="flex justify-between"><dt>Última mensagem recebida</dt><dd className="font-medium text-slate-700">{ago(status.lastInboundAt, now)}</dd></div>
            <div className="flex justify-between"><dt>Último aviso do Evolution</dt><dd className="font-medium text-slate-700">{ago(status.lastEventAt, now)}</dd></div>
          </dl>
        )}
        {status?.connected && webhook && (!webhook.ok || !webhook.history) && (
          <p className="mt-3 rounded-md bg-amber-50 p-2 text-xs text-amber-800">
            O webhook precisa de ajuste: clique em “Conectar WhatsApp” (ou “Só preparar o Evolution”) para corrigir. Sem isso, mensagens novas ou o histórico podem não chegar ao painel.
          </p>
        )}
      </div>

      {/* QR / código */}
      {!status?.connected && !serverDown && status?.configured && (
        <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
          {showingQr ? (
            <div className="flex flex-col items-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={status!.qr!.base64} alt="QR code do WhatsApp" className={`h-72 w-72 ${qrSecondsLeft === 0 ? "opacity-30" : ""}`} />
              {qrSecondsLeft > 0 ? (
                <p className="mt-2 text-slate-600">Leia agora: expira em <strong>{qrSecondsLeft}s</strong></p>
              ) : (
                <p className="mt-2 text-red-600">QR expirado. Clique em “Conectar WhatsApp” para gerar outro.</p>
              )}
              <ol className="mt-3 list-decimal space-y-1 pl-5 text-xs text-slate-500">
                <li>No celular, abra o WhatsApp Business → Configurações → Aparelhos conectados.</li>
                <li>Toque em “Conectar um aparelho” e aponte para este QR.</li>
                <li>Se perguntar quanto histórico compartilhar, escolha o máximo.</li>
              </ol>
            </div>
          ) : (
            <p className="text-slate-600">Nenhum QR na tela. Clique em “Conectar WhatsApp” abaixo para gerar um.</p>
          )}
        </div>
      )}

      {/* Ações */}
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap gap-2">
          <button
            onClick={connectAll}
            disabled={working !== null || !status?.configured || serverDown}
            className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {working === "connect" ? "Gerando QR..." : status?.connected ? "Reconectar WhatsApp (novo QR)" : "Conectar WhatsApp"}
          </button>
          <button
            onClick={() => run("setup", async () => {
              const json = await post("/api/admin/evolution/setup");
              setDetails(json);
              busy.current = false;
              await refresh();
              const firstError = (json.results?.attempts ?? []).find((a: any) => a.error)?.error;
              setMessage({
                tone: json.ok && json.historyEvent ? "ok" : "error",
                text: !json.ok
                  ? `Não foi possível cadastrar o webhook no Evolution${firstError ? `: ${JSON.stringify(firstError)}` : ""}. Veja os detalhes.`
                  : json.historyEvent
                    ? "Evolution preparado (webhook e histórico automático ligados)."
                    : `Webhook cadastrado, mas o Evolution recusou o evento de histórico${firstError ? `: ${JSON.stringify(firstError)}` : ""}. As mensagens novas funcionam; o histórico precisa do importador.`,
              });
            })}
            disabled={working !== null || !status?.configured || serverDown}
            className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {working === "setup" ? "Preparando..." : "Só preparar o Evolution"}
          </button>
          <button
            onClick={importHistory}
            disabled={working !== null || !status?.connected}
            className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            title="Traz as conversas antigas que o Evolution guardou para o painel (a IA não responde nelas)"
          >
            {working === "import" ? "Importando..." : "Importar histórico"}
          </button>
        </div>
        {message && (
          <p className={`mt-3 rounded-md p-2 text-sm ${message.tone === "ok" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>{message.text}</p>
        )}
        {importLog && <p className="mt-3 text-sm text-slate-600">{importLog}</p>}
      </div>

      {/* Código de pareamento */}
      {!status?.connected && !serverDown && status?.configured && (
        <details className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
          <summary className="cursor-pointer font-medium text-slate-700">Sem conseguir ler o QR? Conectar com um código</summary>
          <p className="mt-2 text-slate-500">
            Digite o número do WhatsApp Business (com 55 e DDD), gere o código e, no celular, escolha “Conectar com número de telefone” em Aparelhos conectados.
          </p>
          <div className="mt-2 flex gap-2">
            <input value={pairingNumber} onChange={(event) => setPairingNumber(event.target.value)} placeholder="55 67 9XXXX-XXXX" className="select flex-1" />
            <button
              onClick={() => refresh(pairingNumber)}
              disabled={pairingNumber.replace(/\D/g, "").length < 12}
              className="rounded-md bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-900 disabled:opacity-50"
            >
              Gerar código
            </button>
          </div>
          {status?.qr?.pairingCode && <p className="mt-3 text-center font-mono text-3xl font-semibold tracking-widest text-slate-800">{status.qr.pairingCode}</p>}
        </details>
      )}

      <p className="text-xs text-slate-400">
        Problemas com o histórico? Abra o{" "}
        <a href="/api/admin/evolution/diag" target="_blank" rel="noreferrer" className="underline">
          diagnóstico do Evolution
        </a>{" "}
        e envie o resultado ao suporte (não mostra o conteúdo das mensagens).
      </p>

      {details != null && (
        <details className="rounded-lg border border-slate-200 bg-white p-4 text-xs">
          <summary className="cursor-pointer text-slate-600">Detalhes técnicos (para suporte)</summary>
          <pre className="mt-2 max-h-72 overflow-auto rounded bg-slate-900 p-3 text-slate-100">{JSON.stringify(details, null, 2)}</pre>
        </details>
      )}
    </div>
  );
}
