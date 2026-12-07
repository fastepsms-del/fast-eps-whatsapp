import { NextRequest, NextResponse } from "next/server";
import { evolutionConfig, evolutionFetch, instancePath } from "@/lib/whatsapp/evolutionClient";
import { whatsappProvider } from "@/lib/whatsapp/client";
import { prisma } from "@/lib/db/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* eslint-disable @typescript-eslint/no-explicit-any */

async function readJson(response: Response): Promise<any> {
  return response.json().catch(() => null);
}

/** Confere no Evolution se o webhook do painel está cadastrado e com os eventos necessários. */
async function webhookHealth(): Promise<{ ok: boolean; history: boolean; detail: string }> {
  try {
    const response = await evolutionFetch(instancePath("/webhook/find"));
    const json = await readJson(response);
    const config = json?.webhook ?? json;
    const events: string[] = Array.isArray(config?.events) ? config.events.map((e: string) => String(e).toUpperCase()) : [];
    const url: string = String(config?.url ?? "");
    const enabled = config?.enabled !== false && Boolean(url);
    const pointsHere = url.includes("/api/webhook/evolution");
    return {
      ok: response.ok && enabled && pointsHere && events.includes("MESSAGES_UPSERT"),
      history: events.includes("MESSAGES_SET"),
      detail: !response.ok ? `HTTP ${response.status}` : !url ? "sem webhook cadastrado" : !pointsHere ? "webhook aponta para outro endereço" : "",
    };
  } catch (error) {
    return { ok: false, history: false, detail: String(error) };
  }
}

/**
 * Estado completo da conexão: situação no Evolution, QR (só quando pedido), saúde do webhook e sinais de vida do
 * lado do painel (última mensagem recebida e último aviso do Evolution), para uma falha silenciosa ficar visível.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  // peek=1: só consulta o estado, sem pedir QR novo (pedir de novo a cada poucos segundos invalida o QR na tela).
  // number=<telefone>: pede o código de pareamento (conectar sem QR, digitando um código no celular).
  const peek = request.nextUrl.searchParams.get("peek") === "1";
  const number = (request.nextUrl.searchParams.get("number") ?? "").replace(/\D/g, "");

  try {
    evolutionConfig();
  } catch (error) {
    return NextResponse.json({ configured: false, provider: whatsappProvider(), error: String(error) });
  }

  // Sinais de vida do painel (independem do Evolution responder).
  let lastInboundAt: string | null = null;
  let lastEventAt: string | null = null;
  try {
    const [inbound, event] = await Promise.all([
      prisma.message.findFirst({ where: { direction: "INBOUND" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
      prisma.integrationLog.findFirst({ where: { scope: { in: ["webhook", "whatsapp"] }, message: { startsWith: "Evolution:" } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    ]);
    lastInboundAt = inbound?.createdAt.toISOString() ?? null;
    lastEventAt = event?.createdAt.toISOString() ?? null;
  } catch {
    // banco indisponível: a tela só não mostra esses horários
  }

  try {
    const stateResponse = await evolutionFetch(instancePath("/instance/connectionState"));
    const state = await readJson(stateResponse);
    const stateName: string | null = state?.instance?.state ?? null;
    const connected = stateName === "open";

    let qr: unknown = null;
    if (!connected && stateResponse.ok && !peek) {
      const suffix = number ? `?number=${encodeURIComponent(number)}` : "";
      qr = await readJson(await evolutionFetch(`${instancePath("/instance/connect")}${suffix}`));
    }

    const webhook = stateResponse.ok ? await webhookHealth() : null;

    return NextResponse.json({
      configured: true,
      provider: whatsappProvider(),
      serverUp: true,
      instanceFound: stateResponse.ok,
      httpStatus: stateResponse.status,
      connected,
      stateName,
      state,
      qr,
      webhook,
      lastInboundAt,
      lastEventAt,
    });
  } catch (error) {
    // O servidor do Evolution não respondeu (fora do ar, reiniciando ou sem rede).
    return NextResponse.json({ configured: true, provider: whatsappProvider(), serverUp: false, error: String(error), lastInboundAt, lastEventAt });
  }
}
