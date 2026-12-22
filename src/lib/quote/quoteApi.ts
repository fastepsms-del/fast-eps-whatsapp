/* eslint-disable @typescript-eslint/no-explicit-any */
import { prisma } from "@/lib/db/prisma";
import { logEvent } from "@/lib/logger";
import type { Lead } from "@prisma/client";

/**
 * Integração com a API de orçamentos da Fast EPS (sistema interno de molduras em EPS).
 * A IA só ENVIA os dados do pedido (cliente + medidas); o cálculo é todo do sistema, e a IA nunca recebe nem cita valores.
 * Fica desligada enquanto ORCAMENTO_API_URL, ORCAMENTO_API_KEY e ORCAMENTO_INTEGRACAO_INICIO não estiverem configuradas.
 */

export interface QuoteConfig {
  baseUrl: string;
  apiKey: string;
  startsAt: Date;
}

export function quoteConfig(): QuoteConfig | null {
  const baseUrl = process.env.ORCAMENTO_API_URL?.replace(/\/+$/, "");
  const apiKey = process.env.ORCAMENTO_API_KEY;
  if (!baseUrl || !apiKey) return null;
  // O "só atendimentos novos" agora vem do marco da IA (AI_ONLY_NEW_SINCE) e quem liga/desliga é o painel (Orçamentos).
  return { baseUrl, apiKey, startsAt: new Date(0) };
}

/**
 * Só atendimentos novos (criados depois do início da integração) e sem humano atendendo. Se ORCAMENTO_TESTE_TELEFONES estiver
 * preenchida (números separados por vírgula), só esses números podem usar a integração (liberação gradual).
 */
export function isLeadEligibleForQuote(lead: Pick<Lead, "createdAt" | "humanHandoff"> & { phone?: string }, config: QuoteConfig | null = quoteConfig()): boolean {
  if (!config || lead.humanHandoff || lead.createdAt.getTime() < config.startsAt.getTime()) return false;
  const allowList = (process.env.ORCAMENTO_TESTE_TELEFONES ?? "").split(",").map((p) => p.replace(/\D/g, "")).filter(Boolean);
  if (allowList.length > 0) {
    const phone = (lead.phone ?? "").replace(/\D/g, "");
    if (!phone) return false;
    return allowList.some((allowed) => phone.endsWith(allowed) || allowed.endsWith(phone));
  }
  return true;
}

/**
 * Pedido "simples" o bastante para a IA solicitar e enviar o orçamento sozinha. Tudo que passar disto vai para a equipe.
 * Os limites mudam por variável: ORCAMENTO_MAX_ITENS (padrão 3) e ORCAMENTO_MAX_METROS (padrão 100 m lineares no total).
 */
export function checkSimpleQuote(items: QuoteItemInput[], precisaInstalacao: boolean | undefined): { simple: boolean; reason?: string; kind?: "dados" | "complexo" } {
  const maxItems = Number(process.env.ORCAMENTO_MAX_ITENS) > 0 ? Number(process.env.ORCAMENTO_MAX_ITENS) : 3;
  const maxMeters = Number(process.env.ORCAMENTO_MAX_METROS) > 0 ? Number(process.env.ORCAMENTO_MAX_METROS) : 100;
  // "dados": falta informação (a IA pergunta ao cliente). "complexo": pedido grande demais para sair sozinho (vai para a equipe).
  if (items.length === 0) return { simple: false, kind: "dados", reason: "nenhum item informado" };
  if (items.some((item) => !(Number(item.metragem_linear) > 0))) return { simple: false, kind: "dados", reason: "metragem inválida em algum item" };
  if (items.some((item) => !item.modelo && !(item.largura_cm && item.altura_cm))) return { simple: false, kind: "dados", reason: "falta modelo ou medidas (largura x altura) em algum item" };
  if (precisaInstalacao) return { simple: false, kind: "complexo", reason: "o cliente quer instalação pela Fast EPS" };
  if (items.length > maxItems) return { simple: false, kind: "complexo", reason: `mais de ${maxItems} molduras diferentes` };
  const total = items.reduce((sum, item) => sum + (Number(item.metragem_linear) || 0), 0);
  if (total > maxMeters) return { simple: false, kind: "complexo", reason: `total acima de ${maxMeters} m lineares` };
  return { simple: true };
}

/** 556792615428 -> (67) 99261-5428 (formato do exemplo da API). Se não for um celular brasileiro, devolve os dígitos. */
export function formatBrPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const national = digits.startsWith("55") && digits.length >= 12 ? digits.slice(2) : digits;
  if (national.length === 11) return `(${national.slice(0, 2)}) ${national.slice(2, 7)}-${national.slice(7)}`;
  if (national.length === 10) return `(${national.slice(0, 2)}) ${national.slice(2, 6)}-${national.slice(6)}`;
  return digits;
}

export interface QuoteItemInput {
  modelo?: string;
  largura_cm?: number;
  altura_cm?: number;
  metragem_linear: number;
}

/** Ponto único de mapeamento dos itens da IA para o formato da API (ajustar aqui se o contrato mudar). */
/**
 * Regra da máquina de corte (1 m): metro linear quebrado SEMPRE sobe para o próximo metro inteiro, e só um. 8,2 -> 9; 8,5 -> 9; 8,75 -> 9; 9,1 -> 10;
 * 7,5 -> 8; inteiro continua igual (8 -> 8). Nunca soma metros a mais além do próximo inteiro.
 */
export function roundUpLinearMeters(value: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return n;
  return Math.ceil(n - 1e-9);
}

export function toApiItem(item: QuoteItemInput, modalidade?: "so_material" | "com_instalacao"): Record<string, unknown> {
  // Nomes confirmados pela API: "metragem" (metros lineares) e "catalogo_codigo" (modelo do catálogo) OU largura_cm + altura_cm.
  // Largura x altura têm prioridade: o campo "modelo" às vezes chega com texto descritivo ("fachada frontal"), e a API recusa (422) o que não é um código do catálogo.
  const mapped: Record<string, unknown> = { produto: "moldura_eps", metragem: roundUpLinearMeters(Number(item.metragem_linear)) };
  if (item.largura_cm && item.altura_cm) {
    mapped.largura_cm = Number(item.largura_cm);
    mapped.altura_cm = Number(item.altura_cm);
  } else if (item.modelo) {
    mapped.catalogo_codigo = String(item.modelo).trim();
  }
  // Só vai se a API do sistema de orçamentos aceitar (ORCAMENTO_ENVIA_MODALIDADE=1); sem isso, a instalação não entra no cálculo.
  if (modalidade) mapped.modalidade = modalidade;
  return mapped;
}

export interface QuoteRequest {
  lead: Lead;
  nome: string;
  cidade?: string;
  endereco?: string;
  itens: QuoteItemInput[];
  observacoes?: string;
  /** Só para testes: chave de idempotência própria (senão é derivada do lead e dos itens). */
  idempotencyKey?: string;
  /** Força o modo de teste nesta chamada (a rota de teste sempre usa). Senão vale a variável ORCAMENTO_MODO_TESTE=1. */
  testMode?: boolean;
  /** Instalação ou só material por item, se a API aceitar (variável ORCAMENTO_ENVIA_MODALIDADE=1). */
  modalidade?: "so_material" | "com_instalacao";
  /** Só para a rota de teste: ignora a regra de "atendimento novo" (a integração continua desligada para clientes reais). */
  bypassEligibility?: boolean;
  /** Só para testes: recebe cada chamada à API (rota, status e resposta, sem a chave). */
  trace?: Array<{ rota: string; enviado: unknown; status: number; resposta: unknown }>;
}

export type QuoteResult =
  | { ok: true; id: string; urlPublica: string | null; status: string | null; clienteCriado: boolean | null; clienteId: string; nomeEnviado: string; telefoneEnviado: string; sistema: string }
  | { ok: false; kind: "dados" | "recusado" | "erro"; errors: Array<{ campo?: string; mensagem?: string }>; message: string };

async function call(config: QuoteConfig, path: string, body: unknown, testMode: boolean): Promise<{ status: number; json: any; raw?: string; contentType?: string }> {
  const response = await fetch(`${config.baseUrl}${path}`, {
    method: "POST",
    // X-Modo-Teste: 1 faz o sistema marcar cliente e orçamento como [TESTE]. Em produção real, ORCAMENTO_MODO_TESTE fica desligado.
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json", ...(testMode ? { "X-Modo-Teste": "1" } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text().catch(() => "");
  try {
    return { status: response.status, json: JSON.parse(text) };
  } catch {
    // Resposta que não é JSON (ex.: página de login/erro do servidor): guarda um trecho para diagnóstico.
    return { status: response.status, json: null, raw: text.slice(0, 400), contentType: response.headers.get("content-type") ?? undefined };
  }
}

function extractErrors(json: any): Array<{ campo?: string; mensagem?: string }> {
  if (Array.isArray(json?.erros)) return json.erros;
  if (typeof json?.erro === "string") return [{ mensagem: json.erro }];
  if (typeof json?.message === "string") return [{ mensagem: json.message }];
  return [];
}

/** Cadastra (ou localiza) o cliente e solicita o orçamento. Nunca lança erro: devolve o resultado para a IA decidir. */
export async function requestQuote(request: QuoteRequest): Promise<QuoteResult> {
  const config = quoteConfig();
  if (!config) return { ok: false, kind: "erro", errors: [], message: "Integração de orçamento não configurada" };
  if (!request.bypassEligibility && !isLeadEligibleForQuote(request.lead, config)) {
    return { ok: false, kind: "recusado", errors: [], message: "Atendimento anterior ao início da integração ou em atendimento humano" };
  }

  try {
    const firstInbound = await prisma.message.findFirst({ where: { leadId: request.lead.id, direction: "INBOUND" }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
    const primeiraMensagemEm = (firstInbound?.createdAt ?? request.lead.createdAt).toISOString();

    const clientePayload = {
      nome: request.nome,
      telefone: formatBrPhone(request.lead.phone),
      cidade: request.cidade,
      endereco: request.endereco,
      primeira_mensagem_em: primeiraMensagemEm,
    };
    const testMode = request.testMode ?? process.env.ORCAMENTO_MODO_TESTE === "1";
    const cliente = await call(config, "/api/ia/clientes", clientePayload, testMode);
    request.trace?.push({ rota: "POST /api/ia/clientes", enviado: clientePayload, status: cliente.status, resposta: cliente.json ?? { naoEJson: cliente.raw, contentType: cliente.contentType } });
    if (cliente.status === 422) {
      const errors = extractErrors(cliente.json);
      return { ok: false, kind: "dados", errors, message: "A API recusou o cadastro do cliente" };
    }
    const clienteId = cliente.json?.cliente_id;
    if (cliente.status >= 300 || !clienteId) {
      await logEvent({ scope: "whatsapp", level: "error", message: `API de orçamento: falha ao cadastrar cliente (HTTP ${cliente.status})`, metadata: { resposta: cliente.json } });
      return { ok: false, kind: "erro", errors: extractErrors(cliente.json), message: `HTTP ${cliente.status} no cadastro do cliente` };
    }

    const itens = request.itens.map((item) => toApiItem(item, process.env.ORCAMENTO_ENVIA_MODALIDADE === "1" ? request.modalidade : undefined));
    // Mesma chave para o mesmo pedido: se a IA repetir a chamada, a API devolve o mesmo orçamento e não duplica.
    const idempotencyKey = request.idempotencyKey ?? `${request.lead.id}:${JSON.stringify(itens)}`.slice(0, 190);
    const orcamentoPayload = {
      chave_idempotencia: idempotencyKey,
      cliente_id: clienteId,
      primeira_mensagem_em: primeiraMensagemEm,
      itens,
      observacoes: request.observacoes,
    };
    const orcamento = await call(config, "/api/ia/orcamentos", orcamentoPayload, testMode);
    request.trace?.push({ rota: "POST /api/ia/orcamentos", enviado: orcamentoPayload, status: orcamento.status, resposta: orcamento.json ?? { naoEJson: orcamento.raw, contentType: orcamento.contentType } });
    if (orcamento.status === 422) {
      const errors = extractErrors(orcamento.json);
      await logEvent({ scope: "whatsapp", level: "warn", message: "API de orçamento recusou os dados (422)", metadata: { erros: errors } });
      return { ok: false, kind: "dados", errors, message: "A API recusou os dados do orçamento" };
    }
    if (orcamento.status >= 300 || !orcamento.json?.id) {
      await logEvent({ scope: "whatsapp", level: "error", message: `API de orçamento: falha ao criar orçamento (HTTP ${orcamento.status})`, metadata: { resposta: orcamento.json } });
      return { ok: false, kind: "erro", errors: extractErrors(orcamento.json), message: `HTTP ${orcamento.status} ao criar o orçamento` };
    }

    await logEvent({ scope: "whatsapp", level: "info", message: `Orçamento solicitado à API: ${orcamento.json.id}`, metadata: { leadId: request.lead.id } });
    return {
      ok: true,
      id: String(orcamento.json.id),
      urlPublica: typeof orcamento.json.url_publica === "string" ? orcamento.json.url_publica : null,
      status: typeof orcamento.json.status === "string" ? orcamento.json.status : null,
      clienteCriado: typeof cliente.json?.criado === "boolean" ? cliente.json.criado : null,
      clienteId: String(clienteId),
      nomeEnviado: request.nome,
      telefoneEnviado: clientePayload.telefone,
      sistema: config.baseUrl.replace(/^https?:\/\//, ""),
    };
  } catch (error) {
    await logEvent({ scope: "whatsapp", level: "error", message: `API de orçamento indisponível: ${String(error)}` });
    return { ok: false, kind: "erro", errors: [], message: String(error) };
  }
}

/** Só cadastra (ou localiza) o cliente no sistema de orçamentos, sem pedir orçamento. */
export async function registerClientOnly(input: { lead: Lead; nome: string; cidade?: string; testMode?: boolean }): Promise<{ ok: true; clienteId: string; criado: boolean | null; nome: string; telefone: string; sistema: string } | { ok: false; message: string }> {
  const config = quoteConfig();
  if (!config) return { ok: false, message: "Integração de orçamento não configurada" };
  try {
    const firstInbound = await prisma.message.findFirst({ where: { leadId: input.lead.id, direction: "INBOUND" }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
    const payload = {
      nome: input.nome,
      telefone: formatBrPhone(input.lead.phone),
      cidade: input.cidade,
      primeira_mensagem_em: (firstInbound?.createdAt ?? input.lead.createdAt).toISOString(),
    };
    const response = await call(config, "/api/ia/clientes", payload, input.testMode ?? process.env.ORCAMENTO_MODO_TESTE === "1");
    const id = response.json?.cliente_id;
    if (response.status >= 300 || !id) {
      const errors = extractErrors(response.json);
      return { ok: false, message: `HTTP ${response.status}${errors.length ? `: ${errors.map((e) => e.mensagem).join("; ")}` : ""}` };
    }
    return { ok: true, clienteId: String(id), criado: typeof response.json?.criado === "boolean" ? response.json.criado : null, nome: input.nome, telefone: payload.telefone, sistema: config.baseUrl.replace(/^https?:\/\//, "") };
  } catch (error) {
    return { ok: false, message: String(error) };
  }
}

export interface QueueSubmission {
  lead: Lead;
  nome: string;
  cidade?: string;
  endereco?: string;
  resumo: string;
  testMode?: boolean;
}

export type QueueResult =
  | { ok: true; via: "solicitacao" | "cliente"; id: string | null; clienteId: string | null; url: string | null; nome: string; telefone: string; sistema: string; criado: boolean | null; resumoEnviado: boolean }
  | { ok: false; message: string };

/**
 * Coloca o cliente na FILA do sistema de orçamentos, com o resumo da conversa. Usa POST /api/ia/solicitacoes (cliente + resumo)
 * quando o sistema tiver essa rota; se não tiver (404/405), cadastra só o cliente em /api/ia/clientes e avisa que o resumo não foi junto.
 * Não cria orçamento calculado e não envia nada ao cliente.
 */
export async function submitToQueue(input: QueueSubmission): Promise<QueueResult> {
  const config = quoteConfig();
  if (!config) return { ok: false, message: "Integração de orçamento não configurada" };
  const testMode = input.testMode ?? process.env.ORCAMENTO_MODO_TESTE === "1";
  try {
    const firstInbound = await prisma.message.findFirst({ where: { leadId: input.lead.id, direction: "INBOUND" }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
    const primeiraMensagemEm = (firstInbound?.createdAt ?? input.lead.createdAt).toISOString();
    const telefone = formatBrPhone(input.lead.phone);
    const sistema = config.baseUrl.replace(/^https?:\/\//, "");

    const payload = {
      chave_idempotencia: `fila:${input.lead.id}`,
      origem: "whatsapp",
      primeira_mensagem_em: primeiraMensagemEm,
      cliente: { nome: input.nome, telefone, cidade: input.cidade, endereco: input.endereco },
      resumo: input.resumo,
      observacoes: input.resumo,
      itens: [],
    };
    const solicitacao = await call(config, "/api/ia/solicitacoes", payload, testMode);
    if (solicitacao.status < 300 && solicitacao.json) {
      return {
        ok: true,
        via: "solicitacao",
        id: solicitacao.json.id != null ? String(solicitacao.json.id) : null,
        clienteId: solicitacao.json.cliente_id != null ? String(solicitacao.json.cliente_id) : null,
        url: typeof solicitacao.json.url_publica === "string" ? solicitacao.json.url_publica : typeof solicitacao.json.url_interna === "string" ? solicitacao.json.url_interna : null,
        nome: input.nome,
        telefone,
        sistema,
        criado: typeof solicitacao.json.criado === "boolean" ? solicitacao.json.criado : null,
        resumoEnviado: true,
      };
    }
    if (solicitacao.status === 422) {
      return { ok: false, message: `A rota de solicitações recusou: ${extractErrors(solicitacao.json).map((e) => `${e.campo ?? ""} ${e.mensagem ?? ""}`).join("; ") || "422"}` };
    }

    // Sem rota de solicitações (404/405/outro): cadastra só o cliente.
    const cliente = await call(config, "/api/ia/clientes", { nome: input.nome, telefone, cidade: input.cidade, endereco: input.endereco, primeira_mensagem_em: primeiraMensagemEm }, testMode);
    const id = cliente.json?.cliente_id;
    if (cliente.status >= 300 || !id) return { ok: false, message: `HTTP ${cliente.status} no cadastro do cliente${extractErrors(cliente.json).length ? `: ${extractErrors(cliente.json).map((e) => e.mensagem).join("; ")}` : ""}` };
    return { ok: true, via: "cliente", id: null, clienteId: String(id), url: null, nome: input.nome, telefone, sistema, criado: typeof cliente.json?.criado === "boolean" ? cliente.json.criado : null, resumoEnviado: false };
  } catch (error) {
    return { ok: false, message: String(error) };
  }
}
