import { NextRequest, NextResponse } from "next/server";
import { evolutionConfig, evolutionFetch, instancePath } from "@/lib/whatsapp/evolutionClient";
import { whatsappProvider } from "@/lib/whatsapp/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

/** Estado da conexão do número no Evolution; se ainda não estiver conectado, devolve o QR code. */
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

  try {
    const stateResponse = await evolutionFetch(instancePath("/instance/connectionState"));
    const state = await readJson(stateResponse);
    const connected = (state as { instance?: { state?: string } } | null)?.instance?.state === "open";

    let qr: unknown = null;
    if (!connected && stateResponse.ok && !peek) {
      const suffix = number ? `?number=${encodeURIComponent(number)}` : "";
      qr = await readJson(await evolutionFetch(`${instancePath("/instance/connect")}${suffix}`));
    }

    return NextResponse.json({
      configured: true,
      provider: whatsappProvider(),
      instanceFound: stateResponse.ok,
      httpStatus: stateResponse.status,
      connected,
      state,
      qr,
    });
  } catch (error) {
    return NextResponse.json({ configured: true, provider: whatsappProvider(), error: String(error) });
  }
}
