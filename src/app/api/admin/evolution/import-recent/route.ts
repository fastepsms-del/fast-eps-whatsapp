import { NextRequest, NextResponse } from "next/server";
import { evolutionFindRecentMessages } from "@/lib/whatsapp/evolutionClient";
import { logEvent } from "@/lib/logger";
import { HISTORY_DAYS, saveHistoryBatch } from "@/lib/whatsapp/historyImport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PAGE_SIZE = 40; // páginas pequenas: o Evolution é lento para devolver blocos grandes

/**
 * Importa as mensagens recentes (últimos HISTORY_DAYS dias) direto do Evolution, uma página por chamada, sem
 * listar conversas. O painel chama de novo com a próxima página até `done`.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const body = (await request.json().catch(() => ({}))) as { page?: number };
  const page = Math.max(1, Number(body.page) || 1);
  const since = new Date(Date.now() - HISTORY_DAYS * 24 * 60 * 60 * 1000);

  try {
    const records = await evolutionFindRecentMessages(page, PAGE_SIZE, since.toISOString());
    const stamps = records.map((r: { messageTimestamp?: number | string }) => Number(r.messageTimestamp)).filter((n: number) => Number.isFinite(n) && n > 0);
    const recent = records.filter((r: { messageTimestamp?: number | string }) => Number(r.messageTimestamp) * 1000 >= since.getTime());
    const saved = await saveHistoryBatch(recent);
    // Ordem do Evolution: da mais nova para a mais antiga. Se a página inteira já é antiga (ou veio vazia/curta), terminou.
    const newest = stamps.length ? Math.max(...stamps) * 1000 : 0;
    const done = records.length < PAGE_SIZE || newest < since.getTime() || recent.length === 0;
    return NextResponse.json({
      ok: true,
      page,
      next: page + 1,
      done,
      fetched: records.length,
      recent: recent.length,
      messages: saved.messages,
      newLeads: saved.newLeads,
      conversations: saved.conversations,
    });
  } catch (error) {
    await logEvent({ scope: "admin", level: "error", message: `Importação de histórico falhou na página ${page}: ${String(error)}` });
    return NextResponse.json({ ok: false, error: String(error) }, { status: 502 });
  }
}
