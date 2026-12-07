import { NextResponse } from "next/server";
import { evolutionFetch, instancePath } from "@/lib/whatsapp/evolutionClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function call(path: string, method: string): Promise<{ ok: boolean; status: number; body: unknown }> {
  const response = await evolutionFetch(path, { method });
  return { ok: response.ok, status: response.status, body: await response.json().catch(() => null) };
}

/**
 * Força o Evolution a sair da sessão atual (logout) e a reiniciar a instância, para gerar um QR novo.
 * Usado quando o painel ainda diz "conectado" depois de o aparelho ter sido desconectado no celular.
 * Não apaga a instância nem o histórico guardado.
 */
export async function POST(): Promise<NextResponse> {
  const results: Record<string, unknown> = {};
  try {
    results.logout = await call(instancePath("/instance/logout"), "DELETE");
    await new Promise((resolve) => setTimeout(resolve, 2000));
    results.restart = await call(instancePath("/instance/restart"), "POST");
    await new Promise((resolve) => setTimeout(resolve, 3000));
    results.state = await call(instancePath("/instance/connectionState"), "GET");
    // Pede o QR já aqui; o Evolution às vezes devolve count 0 nos primeiros segundos, então tenta de novo.
    // O QR volta na própria resposta para a página mostrá-lo na hora, sem depender de nova consulta.
    let qr: { base64?: string; pairingCode?: string | null } | null = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const connect = await call(instancePath("/instance/connect"), "GET");
      const body = connect.body as { base64?: string; pairingCode?: string | null } | null;
      const hasQr = Boolean(body?.base64);
      results.connect = { attempt: attempt + 1, status: connect.status, hasQr, body: hasQr ? "(QR gerado)" : connect.body };
      if (hasQr) {
        qr = { base64: body?.base64, pairingCode: body?.pairingCode ?? null };
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    return NextResponse.json({ ok: true, results, qr });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error), results }, { status: 502 });
  }
}
