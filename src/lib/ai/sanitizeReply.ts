/**
 * Rede de segurança: tira da resposta da IA qualquer vazamento de marcador interno ou jeito de
 * "mensagem automática" (avisos entre parênteses, assinatura), mesmo que o modelo escorregue.
 */
export function sanitizeReply(text: string): string {
  let clean = text;
  // Marcadores internos do histórico, ex.: "[MENSAGEM ENVIADA MANUALMENTE POR UM ATENDENTE HUMANO, NÃO POR VOCÊ]:"
  clean = clean.replace(/\[[^\]]*(mensagem\s+enviada|atendente\s+humano|contexto:)[^\]]*\]:?/gi, "");
  // Avisos entre parênteses: "(Esta é uma mensagem automática)", "(Esta mensagem foi enviada manualmente ...)"
  clean = clean.replace(/\([^()]*(mensagem\s+autom|enviada\s+manualmente|atendente\s+humano)[^()]*\)/gi, "");
  // Assinatura de mensagem automática
  clean = clean.replace(/^\s*atenciosamente[^\n]*$/gim, "");
  return clean.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
