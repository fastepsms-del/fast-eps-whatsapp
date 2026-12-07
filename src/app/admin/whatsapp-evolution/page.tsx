"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface StatusResponse {
  configured: boolean;
  provider?: string;
  instanceFound?: boolean;
  connected?: boolean;
  qr?: { base64?: string; pairingCode?: string | null } | null;
  error?: string;
  state?: unknown;
}

export default function WhatsAppEvolutionPage() {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [setupResult, setSetupResult] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);

  const qrAt = useRef(0);
  const busy = useRef(false); // durante o botão de reset, a consulta automática fica parada
  const [pairingNumber, setPairingNumber] = useState("");

  const refresh = useCallback(async (number?: string) => {
    try {
      // Com um QR/código recém-gerado na tela, só confere o estado: pedir outro QR a cada 8s o invalidaria.
      const fresh = !number && Date.now() - qrAt.current < 55_000;
      const params = new URLSearchParams();
      if (fresh) params.set("peek", "1");
      if (number) params.set("number", number);
      const response = await fetch(`/api/admin/evolution/status?${params.toString()}`, { cache: "no-store" });
      const json: StatusResponse = await response.json();
      if (busy.current) return; // resposta de uma consulta que começou antes do reset: descarta
      if (json.qr?.base64 || json.qr?.pairingCode) qrAt.current = Date.now();
      // Enquanto o QR/código está na tela (até ~55s) e ainda não conectou, uma resposta sem QR não pode apagá-lo.
      const keepQr = Date.now() - qrAt.current < 55_000 && !json.connected && !json.qr?.base64 && !json.qr?.pairingCode;
      setStatus((previous) => (keepQr ? { ...json, qr: previous?.qr } : json));
    } catch (error) {
      setStatus({ configured: false, error: String(error) });
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(() => {
      if (!busy.current) refresh();
    }, 8000);
    return () => clearInterval(timer);
  }, [refresh]);

  const [importLog, setImportLog] = useState<string>("");
  const [importing, setImporting] = useState(false);

  async function runImport() {
    setImporting(true);
    setImportLog("Importando...");
    let offset = 0;
    let messages = 0;
    let leads = 0;
    try {
      for (let guard = 0; guard < 2000; guard += 1) {
        const response = await fetch("/api/admin/evolution/import-history", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ offset }),
        });
        const json = await response.json();
        if (!json.ok) {
          setImportLog(`Erro: ${json.error ?? "falha"}`);
          return;
        }
        messages += json.messages;
        leads += json.newLeads;
        offset = json.next;
        setImportLog(`Conversa ${Math.min(offset, json.total)} de ${json.total}: ${messages} mensagens, ${leads} contatos novos...`);
        if (json.done) {
          setImportLog(`Pronto: ${messages} mensagens importadas e ${leads} contatos novos no painel.`);
          return;
        }
      }
    } catch (error) {
      setImportLog(`Erro: ${String(error)}`);
    } finally {
      setImporting(false);
    }
  }

  const [resetting, setResetting] = useState(false);

  async function runReset() {
    if (!window.confirm("Isso desconecta o número do Evolution e gera um QR novo para ler no celular. Continuar?")) return;
    setResetting(true);
    busy.current = true;
    try {
      const response = await fetch("/api/admin/evolution/reset", { method: "POST" });
      const json = await response.json();
      setSetupResult(json);
      if (json.qr?.base64) {
        // Mostra o QR devolvido pelo botão e não pede outro por ~55s (cada pedido invalida o anterior).
        qrAt.current = Date.now();
        setStatus((previous) => ({ ...(previous ?? { configured: true }), configured: true, connected: false, instanceFound: true, qr: json.qr }));
      } else {
        busy.current = false;
        await refresh();
      }
    } finally {
      busy.current = false;
      setResetting(false);
    }
  }

  async function runSetup() {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/evolution/setup", { method: "POST" });
      setSetupResult(await response.json());
      await refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-2 text-lg font-semibold text-slate-800">Conexão do WhatsApp (Evolution API)</h1>
      <p className="mb-4 text-sm text-slate-500">
        Provedor ativo no sistema: <strong>{status?.provider ?? "..."}</strong>
      </p>

      {status && !status.configured && (
        <p className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          Evolution ainda não configurado no Vercel (EVOLUTION_API_URL, EVOLUTION_API_KEY, EVOLUTION_INSTANCE).
        </p>
      )}

      {status?.configured && (
        <div className="mb-4 rounded-lg border border-slate-200 bg-white p-4 text-sm">
          {status.connected ? (
            <p className="font-medium text-emerald-700">Número conectado.</p>
          ) : status.instanceFound === false ? (
            <p className="text-slate-600">Instância não encontrada. Clique em &quot;Configurar&quot; para criá-la.</p>
          ) : status.qr?.base64 ? (
            <div>
              <p className="mb-2 text-slate-600">
                No celular: WhatsApp Business → Configurações → Aparelhos conectados → Conectar um aparelho, e leia o QR code.
              </p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={status.qr.base64} alt="QR code do WhatsApp" className="h-72 w-72" />
              <p className="mt-2 text-xs text-slate-500">O QR vale por cerca de 1 minuto. Se expirar, clique em &quot;Desconectar e gerar novo QR&quot; de novo.</p>
            </div>
          ) : (
            <div>
              <p className="text-slate-600">Aguardando o QR code do Evolution...</p>
              <pre className="mt-2 max-h-40 overflow-auto rounded bg-slate-100 p-2 text-xs text-slate-600">
                {JSON.stringify({ state: status.state, qr: status.qr }, null, 2).slice(0, 1500)}
              </pre>
            </div>
          )}
          {status.error && <p className="mt-2 text-red-600">{status.error}</p>}
        </div>
      )}

      <button
        onClick={runSetup}
        disabled={loading || !status?.configured}
        className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
      >
        {loading ? "Configurando..." : "Configurar instância e webhook"}
      </button>

      <button
        onClick={runImport}
        disabled={importing || !status?.connected}
        className="ml-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        title="Traz as conversas antigas do celular para o painel (a IA não responde nelas)"
      >
        {importing ? "Importando..." : "Importar histórico do celular"}
      </button>
      <button
        onClick={runReset}
        disabled={resetting || !status?.configured}
        className="ml-2 rounded-md border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
        title="Use quando o painel diz 'conectado' mas o WhatsApp já foi desconectado no celular, ou as mensagens pararam de chegar"
      >
        {resetting ? "Reiniciando..." : "Desconectar e gerar novo QR"}
      </button>
      {importLog && <p className="mt-2 text-sm text-slate-600">{importLog}</p>}

      {status?.configured && !status.connected && (
        <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4 text-sm">
          <p className="mb-2 font-medium text-slate-700">Sem QR? Conecte com um código</p>
          <p className="mb-2 text-slate-500">
            Digite o número do WhatsApp Business (com 55 e DDD), gere o código e, no celular, escolha &quot;Conectar com número de telefone&quot; em
            Aparelhos conectados.
          </p>
          <div className="flex gap-2">
            <input
              value={pairingNumber}
              onChange={(event) => setPairingNumber(event.target.value)}
              placeholder="55 67 9XXXX-XXXX"
              className="select flex-1"
            />
            <button
              onClick={() => refresh(pairingNumber)}
              disabled={pairingNumber.replace(/\D/g, "").length < 12}
              className="rounded-md bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-900 disabled:opacity-50"
            >
              Gerar código
            </button>
          </div>
          {status.qr?.pairingCode && (
            <p className="mt-3 text-center font-mono text-3xl font-semibold tracking-widest text-slate-800">{status.qr.pairingCode}</p>
          )}
        </div>
      )}

      {setupResult != null && (
        <pre className="mt-4 max-h-[50vh] overflow-auto rounded-md bg-slate-900 p-3 text-xs text-slate-100">
          {JSON.stringify(setupResult, null, 2)}
        </pre>
      )}
    </div>
  );
}
