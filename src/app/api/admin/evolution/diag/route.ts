import { NextResponse } from "next/server";
import { evolutionConfig, evolutionFetch, instancePath } from "@/lib/whatsapp/evolutionClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/* eslint-disable @typescript-eslint/no-explicit-any */

async function timed<T>(label: string, work: () => Promise<T>): Promise<{ label: string; ms: number; result?: T; error?: string }> {
  const started = Date.now();
  try {
    return { label, ms: Date.now() - started, result: await work() };
  } catch (error) {
    return { label, ms: Date.now() - started, error: String(error) };
  }
}

function jidKind(jid: string): string {
  if (jid.endsWith("@g.us")) return "grupo";
  if (jid.endsWith("@lid")) return "lid";
  if (jid.endsWith("@s.whatsapp.net")) return "telefone";
  return "outro";
}

/**
 * Diagnóstico só de leitura: quanto o Evolution guardou (contagens), quanto ele demora para responder e o formato
 * das mensagens, sem o conteúdo delas. Abra no navegador logado como admin e copie o resultado.
 */
export async function GET(): Promise<NextResponse> {
  const { instance } = evolutionConfig();
  const out: Record<string, unknown> = { instance };

  out.fetchInstances = await timed("fetchInstances", async () => {
    const response = await evolutionFetch(`/instance/fetchInstances?instanceName=${encodeURIComponent(instance)}`, { signal: AbortSignal.timeout(20_000) });
    const json: any = await response.json().catch(() => null);
    const item = Array.isArray(json) ? json[0] : json;
    return { status: response.status, connectionStatus: item?.connectionStatus ?? item?.instance?.status, counts: item?._count ?? null, ownerJid: item?.ownerJid ? "(presente)" : null };
  });

  out.sampleMessages = await timed("findMessages (5 mais recentes)", async () => {
    const response = await evolutionFetch(instancePath("/chat/findMessages"), {
      method: "POST",
      body: JSON.stringify({ where: {}, page: 1, offset: 5 }),
      signal: AbortSignal.timeout(50_000),
    });
    const json: any = await response.json().catch(() => null);
    const records: any[] = Array.isArray(json) ? json : json?.messages?.records ?? json?.records ?? [];
    return {
      status: response.status,
      topLevelKeys: json && !Array.isArray(json) ? Object.keys(json) : "array",
      total: json?.messages?.total ?? null,
      pages: json?.messages?.pages ?? null,
      amostra: records.slice(0, 5).map((r) => ({
        jid: r?.key?.remoteJid ? `${jidKind(r.key.remoteJid)}` : null,
        temRemoteJidAlt: Boolean(r?.key?.remoteJidAlt),
        fromMe: r?.key?.fromMe ?? null,
        tipo: r?.messageType ?? null,
        quando: r?.messageTimestamp ? new Date(Number(r.messageTimestamp) * 1000).toISOString() : null,
        chavesDaMensagem: r?.message ? Object.keys(r.message).slice(0, 4) : null,
      })),
    };
  });

  return NextResponse.json(out);
}
