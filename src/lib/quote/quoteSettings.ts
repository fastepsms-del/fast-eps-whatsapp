import { prisma } from "@/lib/db/prisma";

const KEY = "QUOTE_SETTINGS";

export interface QuoteSettings {
  /** A IA envia orçamento sozinha para os clientes novos. */
  auto: boolean;
  /** Modo teste: a IA gera o orçamento, mas o link fica só numa nota interna (não vai ao cliente). */
  test: boolean;
}

export async function getQuoteSettings(): Promise<QuoteSettings> {
  try {
    const row = await prisma.knowledgeConfig.findUnique({ where: { key: KEY } });
    const value = (row?.value ?? {}) as Partial<QuoteSettings>;
    return { auto: value.auto === true, test: value.test === true };
  } catch {
    return { auto: false, test: false };
  }
}

export async function setQuoteSettings(patch: Partial<QuoteSettings>, updatedBy?: string): Promise<QuoteSettings> {
  const next = { ...(await getQuoteSettings()), ...patch };
  await prisma.knowledgeConfig.upsert({
    where: { key: KEY },
    create: { key: KEY, value: next as unknown as object, updatedBy },
    update: { value: next as unknown as object, updatedBy },
  });
  return next;
}
