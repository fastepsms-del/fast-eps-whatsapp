import type { GenerateContentParameters, GenerateContentResponse } from "@google/genai";
import { getGeminiClient, getGeminiModel } from "./geminiClient";
import { logEvent } from "@/lib/logger";

/** Modelos de reserva, usados quando o principal está sobrecarregado ou indisponível (separados por vírgula). */
function fallbackModels(): string[] {
  // O Google recusou o gemini-2.5-flash ("não disponível para novos usuários") e recomendou o 3.5 flash-lite.
  const configured = process.env.GEMINI_FALLBACK_MODELS ?? "gemini-3.5-flash-lite,gemini-3.5-flash";
  return configured.split(",").map((m) => m.trim()).filter(Boolean);
}

const RETRY_DELAYS_MS = [1500, 3500];

/** Erros passageiros do Gemini: sobrecarga (503), limite por minuto (429), falha interna (500) e rede. */
export function isRetryableAiError(error: unknown): boolean {
  const text = String((error as { message?: unknown })?.message ?? error);
  const status = Number((error as { status?: unknown })?.status ?? (error as { code?: unknown })?.code);
  if ([429, 500, 502, 503, 504].includes(status)) return true;
  return /UNAVAILABLE|RESOURCE_EXHAUSTED|overloaded|high demand|"code":\s*(429|500|503|504)|fetch failed|ECONNRESET|ETIMEDOUT|socket hang up/i.test(text);
}

/**
 * Chama o Gemini com resiliência: repete o modelo principal em erro passageiro (com pausa curta) e, se ele continuar
 * fora, tenta os modelos de reserva. Só lança erro quando tudo falhou. O tempo total fica abaixo do limite da função.
 */
export async function generateContentResilient(params: Omit<GenerateContentParameters, "model">): Promise<GenerateContentResponse> {
  const client = getGeminiClient();
  const models = [getGeminiModel(), ...fallbackModels().filter((m) => m !== getGeminiModel())];
  let lastError: unknown = null;

  for (const model of models) {
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
      try {
        return await client.models.generateContent({ ...params, model });
      } catch (error) {
        lastError = error;
        const retryable = isRetryableAiError(error);
        await logEvent({
          scope: "ai",
          level: "warn",
          message: `Gemini falhou (modelo ${model}, tentativa ${attempt + 1}${retryable ? ", passageiro" : ""}): ${String(error).slice(0, 200)}`,
        });
        if (!retryable) break; // erro definitivo neste modelo (ex.: modelo inexistente): vai para o próximo
        if (attempt < RETRY_DELAYS_MS.length) await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
      }
    }
  }
  throw lastError ?? new Error("Gemini indisponível");
}
