import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Rota de uso único: colunas do Click-to-WhatsApp / API de Conversões em "leads". Idempotente; protegida pelo middleware admin. Remover depois de rodar. */
export async function GET(): Promise<NextResponse> {
  const statements = [
    `ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "ctwaClid" TEXT;`,
    `ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "capiLeadSentAt" TIMESTAMP;`,
    `ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "capiQualifiedSentAt" TIMESTAMP;`,
    `ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "capiPurchaseSentAt" TIMESTAMP;`,
  ];
  const results: string[] = [];
  for (const sql of statements) {
    try {
      await prisma.$executeRawUnsafe(sql);
      results.push(`ok: ${sql}`);
    } catch (error) {
      results.push(`erro: ${sql} -> ${String(error)}`);
    }
  }
  return NextResponse.json({ results });
}
