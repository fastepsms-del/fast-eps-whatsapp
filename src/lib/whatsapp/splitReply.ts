const MIN_LENGTH_TO_SPLIT = 160;
const TARGET_PART = 220; // tamanho médio desejado de cada mensagem
const MIN_PART = 60;

/** Posições (índice do início do trecho seguinte) onde dá para cortar: depois de parágrafo ou de fim de frase. */
function boundaries(text: string): number[] {
  const points = new Set<number>();
  const paragraph = /\n\s*\n/g;
  let match: RegExpExecArray | null;
  while ((match = paragraph.exec(text))) points.add(match.index + match[0].length);
  const sentence = /[.!?…]+["')\]]*\s+(?=\S)/g;
  while ((match = sentence.exec(text))) points.add(match.index + match[0].length);
  return Array.from(points).sort((a, b) => a - b);
}

/**
 * Divide uma resposta longa em 2 a 4 mensagens de tamanho parecido, sempre cortando em
 * fim de parágrafo ou de frase. Resposta curta, ou sem ponto de corte bom, continua como uma mensagem só.
 */
export function splitReply(text: string): string[] {
  const clean = text.trim();
  if (clean.length < MIN_LENGTH_TO_SPLIT) return [clean];

  const wanted = Math.min(4, Math.max(2, Math.ceil(clean.length / TARGET_PART)));
  const candidates = boundaries(clean).filter((i) => i >= MIN_PART && clean.length - i >= MIN_PART);
  if (candidates.length === 0) return [clean];

  const cuts: number[] = [];
  for (let k = 1; k < wanted; k += 1) {
    const target = (clean.length * k) / wanted;
    const best = candidates
      .filter((c) => !cuts.includes(c) && (cuts.length === 0 || c - (cuts[cuts.length - 1] ?? 0) >= MIN_PART))
      .sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0];
    if (best !== undefined) cuts.push(best);
  }
  cuts.sort((a, b) => a - b);

  const parts: string[] = [];
  let start = 0;
  for (const cut of cuts) {
    parts.push(clean.slice(start, cut).trim());
    start = cut;
  }
  parts.push(clean.slice(start).trim());
  return parts.filter(Boolean);
}
