import type { GenerateContentParameters, GenerateContentResponse } from "@google/genai";
import { getGeminiClient } from "./geminiClient";
import { logEvent } from "@/lib/logger";

/**
 * Ordem dos modelos: o primeiro é o preferido e os seguintes só entram se ele estiver sobrecarregado ou indisponível.
 * Muda pela variável GEMINI_MODEL_ORDER (separados por vírgula), sem mexer no código. O 3.5 flash escreve de forma
 * mais natural que os modelos "lite"; o gemini-2.5-flash não está mais disponível para chaves novas.
 */
export function modelOrder(): string[] {
  const configured = process.env.GEMINI_MODEL_ORDER ?? "gemini-3.5-flash,gemini-3.1-flash-lite,gemini-3.5-flash-lite";
  const list = configured.split(",").map((m) => m.trim()).filter(Boolean);
  return Array.from(new Set(list));
}

/** Erros passageiros do Gemini: sobrecarga (503), limite por minuto (429), falha interna (500) e rede. */
export function isRetryableAiError(error: unknown): boolean {
  const text = String((error as { message?: unknown })?.message ?? error);
  const status = Number((error as { status?: unknown })?.status ?? (error as { code?: unknown })?.code);
  if ([429, 500, 502, 503, 504].includes(status)) return true;
  return /UNAVAILABLE|RESOURCE_EXHAUSTED|overloaded|high demand|"code":\s*(429|500|503|504)|fetch failed|ECONNRESET|ETIMEDOUT|socket hang up|abort|timeout/i.test(text);
}

// A função do Vercel morre aos 60s sem responder nada. O tempo total fica abaixo disso, e cada chamada tem o seu limite.
const TOTAL_BUDGET_MS = 40_000;
const PER_CALL_MS = 22_000;
const MIN_CALL_MS = 4_000;

/**
 * Chama o Gemini com resiliência e com orçamento de tempo: tenta cada modelo na ordem, passando logo para o próximo
 * quando um está sobrecarregado, lento ou devolve vazio; se sobrar tempo, dá uma segunda volta. Só lança erro quando
 * acaba o tempo ou tudo falhou, sempre antes de a função do Vercel ser encerrada.
 */
// Memória curta de saúde dos modelos (vale enquanto a instância do servidor estiver quente): um modelo que acabou de dar
// timeout/503 vai para o fim da fila por 2 minutos, em vez de a cada chamada gastar ~22 s esperando por ele de novo.
const UNHEALTHY_MS = 120_000;
const unhealthyUntil = new Map<string, number>();

function orderByHealth(models: string[]): string[] {
  const now = Date.now();
  const healthy = models.filter((m) => (unhealthyUntil.get(m) ?? 0) <= now);
  const sick = models.filter((m) => (unhealthyUntil.get(m) ?? 0) > now);
  return [...healthy, ...sick];
}

export async function generateContentResilient(
  params: Omit<GenerateContentParameters, "model">,
  options: { requireText?: boolean } = {},
): Promise<GenerateContentResponse> {
  const client = getGeminiClient();
  const configured = modelOrder();
  const models = orderByHealth(configured);
  const startedAt = Date.now();
  let lastError: unknown = null;

  for (let round = 0; round < 2; round += 1) {
    for (const model of models) {
      const remaining = TOTAL_BUDGET_MS - (Date.now() - startedAt);
      if (remaining < MIN_CALL_MS) throw lastError ?? new Error("Gemini sem tempo restante");
      const timeout = Math.min(PER_CALL_MS, remaining);
      try {
        const response = await client.models.generateContent({
          ...params,
          model,
          config: { ...params.config, abortSignal: AbortSignal.timeout(timeout) },
        });
        // Resposta sem texto e sem chamada de ferramenta é falha deste modelo (ex.: o limite de tokens acabou no
        // "raciocínio"): registra o motivo e tenta o próximo modelo em vez de devolver vazio.
        // requireText: chamada sem ferramentas, que PRECISA devolver a mensagem escrita (modelo "lite" às vezes insiste em chamar função).
        if (!(response.text ?? "").trim() && (options.requireText || !response.functionCalls?.length)) {
          const candidate = response.candidates?.[0];
          await logEvent({
            scope: "ai",
            level: "warn",
            message: `Gemini devolveu resposta vazia (modelo ${model}, motivo: ${candidate?.finishReason ?? "?"})`,
            metadata: { usage: response.usageMetadata ?? null },
          });
          lastError = new Error(`Gemini devolveu resposta vazia (${candidate?.finishReason ?? "?"})`);
          continue;
        }
        await logEvent({ scope: "ai", level: "info", message: `IA respondeu com o modelo ${model}${model === configured[0] ? "" : " (reserva)"}` });
        return response;
      } catch (error) {
        lastError = error;
        if (isRetryableAiError(error)) unhealthyUntil.set(model, Date.now() + UNHEALTHY_MS);
        await logEvent({
          scope: "ai",
          level: "warn",
          message: `Gemini falhou (modelo ${model}${isRetryableAiError(error) ? ", passageiro" : ""}): ${String(error).slice(0, 200)}`,
        });
      }
    }
    // Primeira volta falhou em todos: pequena pausa antes da segunda, se houver tempo.
    if (round === 0) await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw lastError ?? new Error("Gemini indisponível");
}
