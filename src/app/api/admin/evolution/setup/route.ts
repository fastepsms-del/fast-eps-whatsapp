import { NextRequest, NextResponse } from "next/server";
import { evolutionConfig, evolutionFetch, instancePath } from "@/lib/whatsapp/evolutionClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function call(path: string, body?: unknown, method = "POST"): Promise<{ ok: boolean; status: number; body: unknown }> {
  const response = await evolutionFetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  return { ok: response.ok, status: response.status, body: await response.json().catch(() => null) };
}

/**
 * Prepara o Evolution para este sistema: cria a instância se ainda não existir,
 * cadastra o webhook (com o segredo na URL) e liga as opções que evitam ruído
 * (ignorar grupos, não sincronizar histórico). Idempotente.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  let instance: string;
  try {
    instance = evolutionConfig().instance;
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error) }, { status: 400 });
  }

  const secret = process.env.EVOLUTION_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ ok: false, error: "EVOLUTION_WEBHOOK_SECRET não configurado" }, { status: 400 });
  }
  const webhookUrl = `${request.nextUrl.origin}/api/webhook/evolution?secret=${encodeURIComponent(secret)}`;

  const results: Record<string, unknown> = {};

  const state = await call(instancePath("/instance/connectionState"), undefined, "GET");
  results.instanceCheck = { status: state.status };
  if (state.status === 404) {
    results.createInstance = await call("/instance/create", {
      instanceName: instance,
      integration: "WHATSAPP-BAILEYS",
      qrcode: true,
    });
  }

  // Tenta primeiro com o evento de histórico (MESSAGES_SET) e, se o Evolution recusar, só com os essenciais,
  // para o webhook nunca ficar sem configuração. Cada tentativa fica registrada em "attempts".
  const baseEvents = ["MESSAGES_UPSERT", "MESSAGES_UPDATE", "CONNECTION_UPDATE"];
  const withHistory = [...baseEvents, "MESSAGES_SET"];
  const attempts: Array<{ events: string[]; shape: string; ok: boolean; status: number; error?: unknown }> = [];
  let webhook: { ok: boolean; status: number; body: unknown } | null = null;
  let historyEvent = false;

  for (const events of [withHistory, baseEvents]) {
    for (const shape of ["nested", "flat"] as const) {
      const inner = { enabled: true, url: webhookUrl, webhookByEvents: false, webhookBase64: false, events };
      const attempt = await call(instancePath("/webhook/set"), shape === "nested" ? { webhook: inner } : inner);
      const errorBody = attempt.ok ? undefined : (attempt.body as { response?: { message?: unknown }; message?: unknown } | null);
      attempts.push({ events, shape, ok: attempt.ok, status: attempt.status, error: errorBody?.response?.message ?? errorBody?.message });
      if (attempt.ok) {
        webhook = attempt;
        historyEvent = events === withHistory;
        break;
      }
    }
    if (webhook) break;
  }
  results.webhook = webhook ?? { ok: false, attempts };
  results.attempts = attempts;
  results.historyEvent = historyEvent;

  results.settings = await call(instancePath("/settings/set"), {
    rejectCall: false,
    groupsIgnore: true,
    alwaysOnline: false,
    readMessages: false,
    readStatus: false,
    syncFullHistory: true,
  });

  return NextResponse.json({ ok: Boolean(webhook), historyEvent, webhookUrlConfigured: webhookUrl.replace(secret, "***"), results });
}
