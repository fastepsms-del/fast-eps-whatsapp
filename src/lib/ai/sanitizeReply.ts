/**
 * Rede de segurança: tira da resposta da IA qualquer vazamento de marcador interno ou jeito de
 * "mensagem automática" (avisos entre parênteses, assinatura), mesmo que o modelo escorregue.
 */
const TOOL_NAMES = "classify_message|update_lead|set_lead_status|request_human_handoff|solicitar_orcamento_moldura|registrar_qualificacao";
const TOOL_CALL = new RegExp(`\\b(?:${TOOL_NAMES})\\s*\\(`, "i");

export function sanitizeReply(text: string): string {
  // Nota interna ("---INTERNO---") nunca vai ao cliente: corta dali para a frente.
  let clean = text.replace(/-{2,}\s*INTERNO\s*-{2,}[\s\S]*$/i, "");
  // Marcadores internos do histórico, ex.: "[MENSAGEM ENVIADA MANUALMENTE POR UM ATENDENTE HUMANO, NÃO POR VOCÊ]:"
  clean = clean.replace(/\[[^\]]*(mensagem\s+enviada|atendente\s+humano|contexto:)[^\]]*\]:?/gi, "");
  // Avisos entre parênteses: "(Esta é uma mensagem automática)", "(Esta mensagem foi enviada manualmente ...)"
  clean = clean.replace(/\([^()]*(mensagem\s+autom|enviada\s+manualmente|atendente\s+humano)[^()]*\)/gi, "");
  // Chamadas de ferramenta escritas como texto, ex.: "classify_message(intent='ORCAMENTO')" (nunca devem chegar ao cliente).
  clean = clean.replace(/```[a-z_]*\s*[\s\S]*?```/gi, (block) => (TOOL_CALL.test(block) ? "" : block));
  // Remove só a chamada (aceita um nível de parênteses dentro) e preserva o resto da linha.
  clean = clean.replace(new RegExp(`\\b(?:${TOOL_NAMES})\\s*\\((?:[^()]|\\([^()]*\\))*\\)`, "gi"), "");
  // Assinatura de mensagem automática
  clean = clean.replace(/^\s*atenciosamente[^\n]*$/gim, "");
  return clean.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
