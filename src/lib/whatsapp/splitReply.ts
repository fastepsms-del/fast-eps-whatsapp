/** Limite de uma resposta da IA. Mensagem comprida demais vira pilha de texto e soa automático. */
export const MAX_REPLY_LENGTH = 240;

/** Quebra em frases (mantendo a pontuação). */
function sentences(text: string): string[] {
  return text
    .replace(/\s*\n+\s*/g, " ")
    .split(/(?<=[.!?…])\s+(?=\S)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Garante UMA mensagem curta (até ~240 caracteres): fica com as primeiras frases que cabem
 * e, se houver link (catálogo, orçamento, Instagram), preserva a frase do link.
 * Nunca corta no meio de uma frase. Mantém o nome por compatibilidade com quem chama.
 */
export function splitReply(text: string): string[] {
  const clean = text.trim();
  if (clean.length <= MAX_REPLY_LENGTH) return [clean];

  const list = sentences(clean);
  if (list.length <= 1) return [clean];

  const hasLink = (s: string) => /https?:\/\//i.test(s);
  const linkIdx = list.findIndex(hasLink);
  const chosen: number[] = [];
  let size = 0;

  // O link vem primeiro na reserva: é o que o cliente precisa receber.
  if (linkIdx >= 0) {
    chosen.push(linkIdx);
    size = (list[linkIdx] ?? "").length;
  }
  for (let i = 0; i < list.length; i += 1) {
    if (chosen.includes(i)) continue;
    const len = (list[i] ?? "").length + 1;
    // sempre aceita a primeira frase; as demais só se couberem
    if (chosen.length === 0 || size + len <= MAX_REPLY_LENGTH) {
      chosen.push(i);
      size += len;
    } else if (!hasLink(list[i] ?? "")) {
      break;
    }
  }
  chosen.sort((a, b) => a - b);
  return [chosen.map((i) => list[i]).join(" ")];
}
