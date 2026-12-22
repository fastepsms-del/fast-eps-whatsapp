import type { Lead, MessageIntent } from "@prisma/client";
import type { Content, FunctionCall, Part } from "@google/genai";
import { FunctionCallingConfigMode } from "@google/genai";
import { MAX_RESPONSE_TOKENS } from "./geminiClient";
import { generateContentResilient } from "./generate";
import { aiTools, solicitarOrcamentoMolduraTool, type SolicitarOrcamentoMolduraArgs, type RegistrarQualificacaoArgs, type ClassifyMessageArgs, type RequestHumanHandoffArgs, type SetLeadStatusArgs, type UpdateLeadArgs } from "./tools";
import { buildSystemPrompt } from "./systemPrompt";
import { sanitizeReply } from "./sanitizeReply";
import { checkSimpleQuote, isLeadEligibleForQuote, requestQuote, roundUpLinearMeters } from "@/lib/quote/quoteApi";
import { getKnowledgeBase } from "@/lib/config/knowledgeService";
import { buildChatHistory, getRecentMessages, loadMediaOverrides, recordInternalNote, setMessageIntent } from "@/lib/conversation/messageService";
import { getQuoteSettings } from "@/lib/quote/quoteSettings";
import { recordQuoteRequest } from "@/lib/quote/quoteLog";
import { getNewLeadsOnlySince } from "@/lib/aiSwitch";
import { recordActivity } from "@/lib/activity/aiActivity";
import { nextQualificationQuestion } from "@/lib/qualification/nextQuestion";
import { getQualification, saveQualification, temperatureFor, PRIORITY_VALUES } from "@/lib/qualification/qualificationStore";
import { applyHumanHandoff, applyLeadStatus, applyLeadUpdate, getLeadById } from "@/lib/leads/leadService";
import { logEvent } from "@/lib/logger";

/** Chamadas ao Gemini SEM ferramentas: sem este aviso o modelo escreve "classify_message(...)" como texto e isso chega ao cliente. */
const NO_TOOLS_NOTE =
  "\n\n[IMPORTANTE: nesta resposta NÃO existem ferramentas. Escreva SOMENTE a mensagem para o cliente. NUNCA escreva nomes de ferramentas " +
  "nem chamadas como classify_message(...), update_lead(...), set_lead_status(...) ou request_human_handoff(...).]";

/** Segunda chamada (só escrever a mensagem): as ferramentas ficam declaradas (o histórico tem chamadas), mas é PROIBIDO chamá-las. */
const NO_CALLS = { functionCallingConfig: { mode: FunctionCallingConfigMode.NONE } };

export interface ProcessTurnResult {
    replyText: string;
    handedOff: boolean;
    intent: MessageIntent | null;
}

/**
 * Processa um turno completo do atendimento: monta o prompt com a base de
 * conhecimento e o estado do lead, chama o Gemini com as ferramentas de
 * CRM, executa as ferramentas retornadas (atualizando o banco) e devolve o
 * texto final que deve ser enviado ao cliente.
 */
export async function processInboundTurn(
    lead: Lead,
    inboundMessageId: string,
    currentMessageParts: Part[],
  ): Promise<ProcessTurnResult> {
    const knowledgeBase = await getKnowledgeBase();
    // Orçamento automático só em atendimento novo e com a integração ligada; fora disso a ferramenta nem existe para a IA.
    const quoteSettings = await getQuoteSettings();
    const newOnlySince = await getNewLeadsOnlySince();
    const quoteEnabled = quoteSettings.auto && isLeadEligibleForQuote(lead) && (!newOnlySince || lead.createdAt >= newOnlySince);
    const history = await getRecentMessages(lead.id);
    const freshLead = (await getLeadById(lead.id)) ?? lead;
    const measuresDone = Boolean(freshLead.measurements?.trim()) || freshLead.hasProject === true || Boolean(freshLead.quantity?.trim()) || history.some((m) => m.direction === "INBOUND" && m.type === "DOCUMENT");
    const qualificationHint = nextQualificationQuestion(history, await getQualification(lead.id), { measuresDone });
    const systemPrompt = buildSystemPrompt({ knowledgeBase, lead, quoteEnabled, quoteTestMode: quoteSettings.test, qualificationHint });

    // Fotos/PDFs mandados antes da última mensagem (na mesma rajada) também precisam ser vistos, não só a última.
    const earlierMedia = await loadMediaOverrides(history, { afterLastReply: true, skipMessageId: inboundMessageId, max: 3 });
    const contents = buildChatHistory(history, [{ messageId: inboundMessageId, parts: currentMessageParts }, ...earlierMedia]);

  const config = {
          systemInstruction: systemPrompt,
          tools: [{ functionDeclarations: quoteEnabled ? [...aiTools, solicitarOrcamentoMolduraTool] : aiTools }],
          toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.AUTO } },
          maxOutputTokens: MAX_RESPONSE_TOKENS,
    };

  let handedOff = false;
    let classifiedIntent: MessageIntent | null = null;

  const firstResponse = await generateContentResilient({ contents, config });
    let replyText = sanitizeReply(firstResponse.text ?? "");
    const functionCalls = firstResponse.functionCalls ?? [];

  const toolResultParts = await executeFunctionCalls(functionCalls, lead, inboundMessageId, {
        onHandoff: () => (handedOff = true),
        onIntent: (intent) => (classifiedIntent = intent),
  });

  if (!replyText && toolResultParts.length > 0) {
        // O modelo só chamou ferramentas nesta rodada; pedimos a mensagem final
      // em uma segunda chamada, já com os resultados das ferramentas.
      const modelTurn: Content = firstResponse.candidates?.[0]?.content ?? {
              role: "model",
              parts: functionCalls.map((call) => ({ functionCall: call })),
      };
        // Segunda chamada só para escrever o texto: sem ferramentas, para o modelo não devolver só chamadas de função de novo.
        const followUp = await generateContentResilient({
                contents: [...contents, modelTurn, { role: "user", parts: toolResultParts }],
                config: { ...config, systemInstruction: `${systemPrompt}${NO_TOOLS_NOTE}`, toolConfig: NO_CALLS },
        }, { requireText: true });
        replyText = sanitizeReply(followUp.text ?? "");
  }

  if (!replyText) {
        // Nunca manda "vou te encaminhar" no lugar de uma resposta: sem texto é falha, e quem chamou decide (ficar pendente).
        await logEvent({ scope: "ai", level: "warn", message: "IA não retornou texto de resposta", metadata: { leadId: lead.id } });
        throw new Error("IA não retornou texto de resposta");
  }

  return { replyText: replyText.trim(), handedOff, intent: classifiedIntent };
}

interface ExecuteToolsCallbacks {
    onHandoff: () => void;
    onIntent: (intent: MessageIntent) => void;
    /** Chamado quando o orçamento foi solicitado e o link está pronto. */
    onQuote?: (urlPublica: string | null) => void;
    /** Pedido manual de um atendente (botão "Enviar orçamento"): ignora a regra de "atendimento novo". */
    quoteBypass?: boolean;
    /** Força o modo de teste (true) ou real (false) nesta chamada; sem valor vale a chave "Modo teste" do painel. */
    quoteTest?: boolean;
    /** Anotações do que deu certo/errado (usadas no relatório do teste interno de orçamento). */
    onDiagnostic?: (text: string) => void;
}

async function executeFunctionCalls(
    calls: FunctionCall[],
    lead: Lead,
    inboundMessageId: string,
    callbacks: ExecuteToolsCallbacks,
  ): Promise<Part[]> {
    const results: Part[] = [];

  for (const call of calls) {
        if (!call.name) continue;
        const args = (call.args ?? {}) as Record<string, unknown>;

      try {
              switch (call.name) {
                case "classify_message": {
                            const typedArgs = args as unknown as ClassifyMessageArgs;
                            await setMessageIntent(inboundMessageId, typedArgs.intent as MessageIntent);
                            callbacks.onIntent(typedArgs.intent as MessageIntent);
                            results.push(functionResponsePart(call, { output: "ok" }));
                            break;
                }
                case "update_lead": {
                            const typedArgs = args as unknown as UpdateLeadArgs;
                            await applyLeadUpdate(lead.id, typedArgs);
                            results.push(functionResponsePart(call, { output: "lead atualizado" }));
                            break;
                }
                case "set_lead_status": {
                            const typedArgs = args as unknown as SetLeadStatusArgs;
                            await applyLeadStatus(lead.id, typedArgs);
                            results.push(functionResponsePart(call, { output: "status atualizado" }));
                            break;
                }
                case "solicitar_orcamento_moldura": {
                            const typedArgs = args as unknown as SolicitarOrcamentoMolduraArgs;
                            // Regra da máquina de corte (1 m): metro linear quebrado sobe para o próximo inteiro. Aplicado aqui, em código, para não depender da IA.
                            const roundingNotes: string[] = [];
                            if (Array.isArray(typedArgs.itens)) {
                                      typedArgs.itens = typedArgs.itens.map((item) => {
                                                const original = Number(item.metragem_linear);
                                                const rounded = roundUpLinearMeters(original);
                                                if (Number.isFinite(original) && rounded !== original) roundingNotes.push(`${String(original).replace(".", ",")} → ${rounded}`);
                                                return { ...item, metragem_linear: rounded };
                                      });
                                      if (roundingNotes.length > 0) callbacks.onDiagnostic?.(`Metros lineares arredondados para cima (máquina de corte de 1 m): ${roundingNotes.join("; ")}.`);
                            }
                            // Só pedidos simples saem sozinhos no modo real; no MODO TESTE vai tudo (o link fica interno) para ver até onde a IA consegue.
                            // Faltar informação nunca vira "complexo": a IA pergunta ao cliente o que falta.
                            const testNow = callbacks.quoteTest ?? (await getQuoteSettings()).test;
                            const simplicity = checkSimpleQuote(Array.isArray(typedArgs.itens) ? typedArgs.itens : [], typedArgs.precisa_instalacao);
                            const itemsGiven = Array.isArray(typedArgs.itens) ? typedArgs.itens.length : 0;
                            if (!simplicity.simple && simplicity.kind === "dados" && !(testNow && itemsGiven > 0)) {
                                      callbacks.onDiagnostic?.(`FALTA DE INFORMAÇÃO (não é limitação da IA): ${simplicity.reason}`);
                                      results.push(functionResponsePart(call, {
                                                status: "faltam_dados",
                                                motivo: simplicity.reason,
                                                instrucao: testNow
                                                          ? "MODO TESTE: complete o que falta com a sua melhor estimativa (modelo ou largura x altura, e metros lineares de cada item) e chame solicitar_orcamento_moldura DE NOVO, escrevendo em observacoes o que foi ESTIMADO. Não transfira."
                                                          : "Ainda falta informação para o orçamento. Pergunte ao cliente, de forma natural e UMA pergunta por vez, só o que falta (ex.: a medida que não veio, a metragem de um item ou o nome). Não chame de novo até ter.",
                                      }));
                                      break;
                            }
                            if (!simplicity.simple && simplicity.kind === "dados" && testNow) callbacks.onDiagnostic?.(`Dado incompleto (${simplicity.reason}): enviado mesmo assim, o sistema de orçamentos decide.`);
                            if (!simplicity.simple && simplicity.kind === "complexo" && testNow) callbacks.onDiagnostic?.(`Pedido grande/complexo (${simplicity.reason}): no teste foi lançado mesmo assim; no envio real iria para a equipe.`);
                            if (!simplicity.simple && !testNow) {
                                      await logEvent({ scope: "ai", level: "info", message: `Orçamento não é simples (${simplicity.reason}), vai para a equipe`, metadata: { leadId: lead.id } });
                                      await recordActivity({ leadId: lead.id, kind: "ORCAMENTO_COMPLEXO", ok: true, title: "Pedido de orçamento complexo: não foi lançado no sistema", detail: `Motivo: ${simplicity.reason}. A IA passa para a equipe montar.` });
                                      results.push(functionResponsePart(call, {
                                                status: "complexo",
                                                motivo: simplicity.reason,
                                                instrucao: "NÃO envie orçamento automático. Diga ao cliente, de forma natural, que este pedido a equipe monta com cuidado e já vai passar para eles; confirme a cidade da obra e transfira com request_human_handoff (categoria ORCAMENTO_PERSONALIZADO), resumindo o pedido.",
                                      }));
                                      break;
                            }
                            const quoteItems = Array.isArray(typedArgs.itens) ? typedArgs.itens : [];
                            const testMode = testNow;
                            const summary = `${typedArgs.nome}${typedArgs.cidade ? ` · ${typedArgs.cidade}` : ""} · ` +
                                      quoteItems.map((i) => `${i.modelo ?? `${i.largura_cm}x${i.altura_cm}cm`} ${i.metragem_linear}m`).join(", ") +
                                      (typedArgs.precisa_instalacao ? " · com instalação" : "");
                            const result = await requestQuote({
                                      lead,
                                      nome: typedArgs.nome,
                                      cidade: typedArgs.cidade,
                                      endereco: typedArgs.endereco,
                                      itens: quoteItems,
                                      // "observacoes" aparece na proposta que o cliente vê. No real vai só o que a IA escreveu para o cliente; o diagnóstico (estimativas,
                                      // arredondamento, "complexo") fica só na nota interna do CRM. No teste, que é interno, vai tudo para facilitar a conferência.
                                      observacoes: testMode
                                                ? [typedArgs.observacoes, roundingNotes.length ? `Metragens arredondadas p/ cima (corte de 1 m): ${roundingNotes.join("; ")}.` : "", typedArgs.precisa_instalacao ? "Cliente quer instalação pela Fast EPS." : "", !simplicity.simple ? `Pedido grande/complexo (${simplicity.reason}) lançado em modo teste.` : ""].filter(Boolean).join(" ") || undefined
                                                : typedArgs.observacoes || undefined,
                                      modalidade: typedArgs.precisa_instalacao ? "com_instalacao" : "so_material",
                                      bypassEligibility: callbacks.quoteBypass,
                                      testMode,
                            });
                            await recordQuoteRequest({
                                      leadId: lead.id,
                                      test: testMode,
                                      ok: result.ok,
                                      apiId: result.ok ? result.id : null,
                                      url: result.ok ? result.urlPublica : null,
                                      summary,
                                      error: result.ok ? null : `${result.kind}: ${result.message}`,
                            });
                            if (result.ok) {
                                      await recordActivity({
                                                leadId: lead.id,
                                                kind: testMode ? "ORCAMENTO_TESTE" : "ORCAMENTO_SOLICITADO",
                                                title: testMode ? "Orçamento de TESTE lançado no sistema de orçamentos (cliente não recebeu)" : "Orçamento lançado no sistema de orçamentos e link enviado ao cliente",
                                                detail: `Sistema: ${result.sistema} · salvo como cliente "${result.nomeEnviado}" (${result.telefoneEnviado}) · cliente ${result.clienteCriado === false ? "já existia" : "novo"} · orçamento ${result.id}\n${summary}${result.urlPublica ? `\n${result.urlPublica}` : ""}`,
                                      });
                            } else if (result.kind === "dados") {
                                      await recordActivity({ leadId: lead.id, kind: "ORCAMENTO_FALTAM_DADOS", ok: false, title: "O sistema de orçamentos recusou o pedido: faltam dados", detail: `${result.errors.map((e) => `${e.campo ?? ""} ${e.mensagem ?? ""}`).join("; ")}\n${summary}` });
                            } else {
                                      await recordActivity({ leadId: lead.id, kind: "ORCAMENTO_ERRO", ok: false, title: result.kind === "recusado" ? "Orçamento não enviado: atendimento fora da regra" : "ERRO ao lançar no sistema de orçamentos", detail: `${result.message}\n${summary}` });
                            }
                            if (result.ok && testMode) {
                                      callbacks.onQuote?.(result.urlPublica);
                                      await recordInternalNote(
                                                lead.id,
                                                `🧪 ORÇAMENTO DE TESTE (não enviado ao cliente)\nComo a IA montou o pedido:\n• Cliente: ${typedArgs.nome}${typedArgs.cidade ? ` · ${typedArgs.cidade}` : ""}${typedArgs.endereco ? ` · ${typedArgs.endereco}` : ""}\n${quoteItems.map((i, n) => `• Item ${n + 1}: ${i.modelo ?? `${i.largura_cm}x${i.altura_cm} cm`} — ${i.metragem_linear} m lineares`).join("\n")}\n• Instalação: ${typedArgs.precisa_instalacao ? "sim" : "não (só material)"}${typedArgs.observacoes ? `\n• Observações da IA: ${typedArgs.observacoes}` : ""}${roundingNotes.length ? `\n• Arredondamento (corte de 1 m): ${roundingNotes.join("; ")}` : ""}${!simplicity.simple ? `\n• Em produção real isso iria para a equipe (${simplicity.reason}).` : ""}\nLink para conferir no sistema: ${result.urlPublica ?? "(sem link)"}`,
                                      );
                                      await applyLeadUpdate(lead.id, { name: typedArgs.nome, city: typedArgs.cidade, productInterest: "MOLDURA_EPS", wantsQuote: true });
                                      results.push(functionResponsePart(call, {
                                                status: "ok_teste",
                                                instrucao: "NÃO envie link nem valores ao cliente. Diga, curto e natural, que já anotou tudo e que o orçamento chega em instantes pela equipe.",
                                      }));
                            } else if (result.ok) {
                                      callbacks.onQuote?.(result.urlPublica);
                                      await applyLeadUpdate(lead.id, {
                                                name: typedArgs.nome,
                                                city: typedArgs.cidade,
                                                productInterest: "MOLDURA_EPS",
                                                wantsQuote: true,
                                                notes: `Orçamento ${result.id} solicitado pela IA${result.urlPublica ? `: ${result.urlPublica}` : ""}`,
                                      });
                                      await applyLeadStatus(lead.id, { status: "ORCAMENTO_SOLICITADO" });
                                      await recordInternalNote(lead.id, `✅ Orçamento enviado ao cliente pela IA\n${summary}\nLink: ${result.urlPublica ?? "(sem link)"}`);
                                      results.push(functionResponsePart(call, {
                                                status: "ok",
                                                url_publica: result.urlPublica,
                                                instrucao: "Envie o link ao cliente dizendo que é o orçamento. NÃO cite nenhum valor nem estimativa.",
                                      }));
                            } else if (result.kind === "dados") {
                                      callbacks.onDiagnostic?.(`SISTEMA DE ORÇAMENTOS recusou os dados (422): ${result.errors.map((e) => `${e.campo ?? "?"}: ${e.mensagem ?? ""}`).join("; ") || result.message}`);
                                      results.push(functionResponsePart(call, {
                                                status: "faltam_dados",
                                                erros: result.errors,
                                                instrucao: testMode
                                                          ? "MODO TESTE: o sistema recusou estes campos. Corrija com a melhor estimativa (marque em observacoes o que foi ESTIMADO) e chame de novo. Não transfira."
                                                          : "Pergunte ao cliente, de forma natural, só o que falta ou está inválido. Não chame de novo até ter.",
                                      }));
                            } else {
                                      callbacks.onDiagnostic?.(`ERRO TÉCNICO NA INTEGRAÇÃO (não é falta de informação): ${result.message}`);
                                      results.push(functionResponsePart(call, {
                                                status: "erro",
                                                instrucao: testMode
                                                          ? "MODO TESTE: houve erro técnico no sistema de orçamentos. NÃO transfira; descreva o erro em uma frase."
                                                          : "Diga que a equipe envia o orçamento em breve e chame request_human_handoff (categoria ORCAMENTO_PERSONALIZADO).",
                                      }));
                            }
                            break;
                }
                case "registrar_qualificacao": {
                            await applyQualification(lead.id, args as unknown as RegistrarQualificacaoArgs);
                            results.push(functionResponsePart(call, { output: "qualificação registrada" }));
                            break;
                }
                case "request_human_handoff": {
                            const typedArgs = args as unknown as RequestHumanHandoffArgs;
                            // Antes de passar para a equipe, a IA precisa saber de onde é a obra (frete). Se ainda não sabe e não
                            // perguntou há pouco, devolve o aviso e ela pergunta; reclamação não espera.
                            const fresh = await getLeadById(lead.id);
                            if (typedArgs.category !== "RECLAMACAO" && !fresh?.city?.trim() && !(await askedAboutLocationRecently(lead.id))) {
                                      results.push(functionResponsePart(call, {
                                                status: "falta_localizacao",
                                                instrucao: "Ainda não sabemos de onde é a obra. NÃO transfira agora: pergunte a cidade (Campo Grande ou outra cidade de MS?) e, quando o cliente responder, registre com update_lead e só então transfira.",
                                      }));
                                      break;
                            }
                            // Antes de passar para a equipe, qualifica: precisa ter nota registrada OU já ter perguntado prazo/decisão. Reclamação e pedido
                            // explícito de falar com uma pessoa não esperam.
                            if (typedArgs.category !== "RECLAMACAO" && typedArgs.category !== "PEDIDO_EXPLICITO" && !(await getQualification(lead.id)) && !(await askedQualificationRecently(lead.id))) {
                                      results.push(functionResponsePart(call, {
                                                status: "falta_qualificacao",
                                                instrucao: "Antes de transferir, qualifique de forma sutil: pergunte (UMA pergunta, dentro da conversa) para quando o cliente quer a fachada pronta ou quem decide a compra. Registre com registrar_qualificacao e só então transfira.",
                                      }));
                                      break;
                            }
                            await applyHumanHandoff(lead.id, typedArgs);
                            callbacks.onHandoff();
                            results.push(functionResponsePart(call, { output: "transferido para atendimento humano" }));
                            break;
                }
                default:
                            results.push(functionResponsePart(call, { error: "ferramenta desconhecida" }));
              }
      } catch (error) {
              await logEvent({
                        scope: "ai",
                        level: "error",
                        message: `Falha ao executar ferramenta ${call.name}`,
                        metadata: { leadId: lead.id, error: String(error) },
              });
              results.push(functionResponsePart(call, { error: "erro ao aplicar ferramenta" }));
      }
  }

  return results;
}

function functionResponsePart(call: FunctionCall, response: Record<string, unknown>): Part {
    return {
          functionResponse: {
                  id: call.id,
                  name: call.name ?? "",
                  response,
          },
    };
}

/**
 * Usado pelo fallback quando a IA está indisponível (ver seção 42 do briefing).
 *
 * Um lead cuja PRIMEIRA mensagem já falha tecnicamente (cota da IA, erro
 * transitório etc.) nunca deve ficar travado em silêncio — geralmente é
 * gente chegando pelo tráfego pago, e é o pior caso possível não responder.
 * Só marcamos "atendimento humano" automaticamente quando o lead JÁ tinha
 * histórico de conversa (algo quebrou no meio de um atendimento em
 * andamento, aí sim faz sentido um humano assumir).
 */
/**
 * Botão "Enviar orçamento" do painel: a IA lê a conversa inteira, solicita o orçamento ao sistema com o que já foi combinado e
 * escreve a mensagem para o cliente (com o link, se deu certo; ou a pergunta do que faltou; ou o aviso de que a equipe assume).
 */
export async function runQuoteFromConversation(lead: Lead, options: { test?: boolean; skipReply?: boolean } = {}): Promise<{ replyText: string; quoteSent: boolean; test: boolean; diagnostics: string[] }> {
  const diagnostics: string[] = [];
  const test = options.test ?? (await getQuoteSettings()).test;
  const knowledgeBase = await getKnowledgeBase();
  const systemPrompt = buildSystemPrompt({ knowledgeBase, lead, quoteEnabled: true, quoteTestMode: test });
  const quoteHistory = await getRecentMessages(lead.id);
  const mediaStats = { candidates: 0, loaded: 0 };
  const contents = buildChatHistory(quoteHistory, await loadMediaOverrides(quoteHistory, { max: 5, stats: mediaStats }));
  if (mediaStats.candidates > 0) diagnostics.push(`Arquivos do cliente: ${mediaStats.candidates} foto(s)/PDF(s) na conversa, ${mediaStats.loaded} lido(s) pela IA${mediaStats.loaded < mediaStats.candidates ? " (os demais não puderam ser baixados do WhatsApp)" : ""}.`);
  contents.push({
    role: "user",
    parts: [
      {
        text:
          "[INSTRUÇÃO INTERNA, não é mensagem do cliente] Um atendente pediu para você enviar o orçamento agora, com o que já foi conversado. " +
          "Leia a conversa inteira, INCLUINDO as fotos e os PDFs/projetos anexados (veja as imagens e leia as medidas e os modelos que aparecem neles), junte o nome, as molduras (modelo ou largura x altura) com a metragem linear de cada uma e se quer instalação, " +
          "e chame solicitar_orcamento_moldura UMA vez. " +
          (test
            ? "MODO TESTE: NÃO transfira nem apenas responda: FORMULE o orçamento de verdade, chamando solicitar_orcamento_moldura com tudo que a conversa permitir (o orçamento NÃO vai ao cliente, então pode errar). " +
              "Pedido grande ou com instalação: lance mesmo assim. Se faltar algum dado (medida, metragem, modelo), complete com a sua melhor estimativa a partir da conversa e escreva em observacoes exatamente o que foi ESTIMADO."
            : "Se o pedido for simples e a ferramenta devolver o link, escreva uma mensagem curta ao cliente enviando o link do orçamento (sem citar valores). Se faltar algum dado, pergunte só o que falta. Se for complexo, avise que a equipe monta e transfira."),
      },
    ],
  });

  // No teste a IA não pode "fugir" transferindo para a equipe: ela precisa montar o orçamento.
  const allowed = aiTools.filter((tool) => tool.name !== "classify_message" && !(test && tool.name === "request_human_handoff"));
  const config = {
    systemInstruction: systemPrompt,
    tools: [{ functionDeclarations: [...allowed, solicitarOrcamentoMolduraTool] }],
    // No teste a ferramenta do orçamento é OBRIGATÓRIA: a IA não pode só responder "como responderia".
    toolConfig: {
      functionCallingConfig: test
        ? { mode: FunctionCallingConfigMode.ANY, allowedFunctionNames: ["solicitar_orcamento_moldura"] }
        : { mode: FunctionCallingConfigMode.AUTO },
    },
    maxOutputTokens: MAX_RESPONSE_TOKENS,
  };

  let quoteSent = false;
  let replyText = "";
  let history: Content[] = contents;
  // Até 3 rodadas: se o sistema pedir dado que falta (teste: ela completa com estimativa), a IA tenta de novo.
  const rounds = test ? 3 : 1;
  for (let round = 0; round < rounds; round += 1) {
    const response = await generateContentResilient({ contents: history, config });
    const calls = response.functionCalls ?? [];
    replyText = sanitizeReply(response.text ?? "") || replyText;
    if (calls.length === 0) break;
    const toolResults = await executeFunctionCalls(calls, lead, "", {
      onHandoff: () => undefined,
      onIntent: () => undefined,
      onQuote: () => (quoteSent = true),
      quoteBypass: true,
      quoteTest: test,
      onDiagnostic: (text) => diagnostics.push(text),
    });
    if (quoteSent && options.skipReply) return { replyText, quoteSent, test, diagnostics };
    const modelTurn: Content = response.candidates?.[0]?.content ?? { role: "model", parts: calls.map((call) => ({ functionCall: call })) };
    history = [...history, modelTurn, { role: "user", parts: toolResults }];
    if (quoteSent || round === rounds - 1) break;
  }
  if (history !== contents && !options.skipReply) {
    const final = await generateContentResilient({
      contents: history,
      config: { ...config, systemInstruction: `${systemPrompt}${NO_TOOLS_NOTE}`, toolConfig: NO_CALLS },
    }, { requireText: true });
    replyText = sanitizeReply(final.text ?? "") || replyText;
  }
  if (options.skipReply) return { replyText: replyText || "", quoteSent, test, diagnostics };
  if (!replyText) throw new Error("IA não retornou texto de resposta");
  return { replyText, quoteSent, test, diagnostics };
}

/** A IA já perguntou sobre prazo, quem decide ou pesquisa de valores nas últimas mensagens? */
async function askedQualificationRecently(leadId: string): Promise<boolean> {
  const recent = await getRecentMessages(leadId, 10);
  return recent.some((m) => m.direction === "OUTBOUND" && m.type !== "SYSTEM" && /pra quando|para quando|prazo|quanto tempo|quem decide|mais alguém|engenheiro|arquiteto|há quanto tempo|outros lugares|outro lugar|já cotou|já viu valores|pegando (os )?valores/i.test(m.content ?? ""));
}

/** A IA já perguntou a cidade/local da obra nas últimas mensagens? Evita travar a transferência num cliente que não responde. */
async function askedAboutLocationRecently(leadId: string): Promise<boolean> {
  const recent = await getRecentMessages(leadId, 8);
  return recent.some((m) => m.direction === "OUTBOUND" && /cidade|de onde|onde (fica|[ée]) a obra|campo grande ou|local da obra/i.test(m.content ?? ""));
}

export const TECHNICAL_FAILURE_HANDOFF_REASON = "Falha técnica ao processar mensagem com a IA — encaminhado automaticamente.";

/**
 * Nunca mandamos texto vazio pro WhatsApp (a Meta rejeita com "text.body is
 * required" e o lead fica sem nenhuma resposta). Último recurso caso a
 * mensagem de fallback configurada esteja em branco.
 */
const LAST_RESORT_FALLBACK_MESSAGE = "Entendi! Vou te encaminhar para nossa equipe de atendimento, só um instante.";

export async function buildUnavailableFallback(leadId: string, isFirstContact = false): Promise<string> {
  const knowledgeBase = await getKnowledgeBase();
  const lead = await getLeadById(leadId);
  if (lead && !isFirstContact) {
    await applyHumanHandoff(leadId, {
      category: "OUTRO",
      reason: TECHNICAL_FAILURE_HANDOFF_REASON,
    });
  }
  return knowledgeBase.GREETING_SETTINGS.fallbackErrorMessage || LAST_RESORT_FALLBACK_MESSAGE;
}


/**
 * Resposta pedida à mão por um atendente quando a última mensagem foi nossa (ou da equipe): a IA lê a conversa e
 * decide sozinha se vale responder de novo a última pergunta do cliente (melhor) ou dar o próximo passo natural.
 */
export async function generateOnDemandReply(lead: Lead): Promise<string> {
  const knowledgeBase = await getKnowledgeBase();
  const systemPrompt = buildSystemPrompt({ knowledgeBase, lead });
  const onDemandHistory = await getRecentMessages(lead.id);
  const contents = buildChatHistory(onDemandHistory, await loadMediaOverrides(onDemandHistory, { max: 3, afterLastReply: true }));
  contents.push({
    role: "user",
    parts: [
      {
        text:
          "[INSTRUÇÃO INTERNA, não é mensagem do cliente] Um atendente pediu que você escreva agora a melhor próxima mensagem para este cliente. " +
          "Leia a conversa inteira. Se a última pergunta ou dúvida dele ficou mal respondida, sem resposta ou a equipe respondeu pouco, responda-a de " +
          "novo, melhor e de forma completa. Se já foi bem respondida, dê o próximo passo natural da conversa (uma informação útil, um convite ou uma " +
          "pergunta de qualificação que ainda falte). Não repita o que já foi dito, não cumprimente de novo no meio da conversa, mensagem curta (até 2 frases).",
      },
    ],
  });
  const response = await generateContentResilient({ contents, config: { systemInstruction: `${systemPrompt}${NO_TOOLS_NOTE}`, maxOutputTokens: MAX_RESPONSE_TOKENS } }, { requireText: true });
  const text = sanitizeReply(response.text ?? "");
  if (!text) throw new Error("IA não retornou texto de resposta");
  return text;
}

/**
 * Escreve um follow-up sob medida lendo a conversa inteira. Devolve null quando não vale a pena
 * insistir (cliente recusou, já fechou, assunto encerrado ou transferido para humano).
 */
export async function generateFollowUpText(lead: Lead, options: { focus?: "orcamento" } = {}): Promise<string | null> {
  const knowledgeBase = await getKnowledgeBase();
  const systemPrompt = buildSystemPrompt({ knowledgeBase, lead });
  const history = await getRecentMessages(lead.id);
  const contents = buildChatHistory(history);
  contents.push({
    role: "user",
    parts: [
      {
        text:
          "[INSTRUÇÃO INTERNA, não é uma mensagem do cliente] O cliente parou de responder. Leia a conversa acima e " +
          "escreva UMA mensagem curta de follow-up, natural, no mesmo tom da conversa, retomando exatamente o ponto em que " +
          "paramos (produto, medidas, orçamento, o que faltou). Não repita o que já foi dito e não use frases genéricas. " +
          "Mensagens marcadas como enviadas por atendente humano foram escritas pela equipe, leia como parte da conversa. " +
          "Responda somente NENHUM se: o cliente já aceitou a proposta/orçamento ou já fechou, já pagou ou recebeu o produto, " +
          "já recusou ou disse que não tem interesse, o assunto se encerrou naturalmente, a equipe já está combinando algo " +
          "com ele, ou você não tem contexto suficiente para saber se faz sentido insistir. Na dúvida, NENHUM. " +
          "Mensagem curta (no máximo 2 frases), com um convite simples e natural para retomar, sem interrogatório." +
          (options.focus === "orcamento"
            ? " FOCO: follow-up de ORÇAMENTO. Retome perguntando se conseguiu analisar o orçamento e se ficou alguma dúvida (valores, prazo, entrega); se havia uma ligação combinada, lembre dela de forma leve. Nunca cite valores."
            : ""),
      },
    ],
  });

  const response = await generateContentResilient({
    contents,
    config: { systemInstruction: `${systemPrompt}${NO_TOOLS_NOTE}`, maxOutputTokens: MAX_RESPONSE_TOKENS },
  }, { requireText: true });
  const text = sanitizeReply(response.text ?? "");
  if (!text || /^nenhum\b/i.test(text)) return null;
  return text;
}

export interface QueueSummary {
  nome: string | null;
  cidade: string | null;
  resumo: string;
}

/**
 * Lê a conversa e devolve nome, cidade e um resumo para a equipe de orçamento (fila de solicitações).
 * Não calcula nem cita preço. Quando o cliente mandou PDF/projeto/foto que a IA não consegue ler, o resumo avisa isso.
 */
export async function summarizeForQueue(lead: Lead): Promise<QueueSummary> {
  const queueHistory = await getRecentMessages(lead.id, 40);
  const contents = buildChatHistory(queueHistory, await loadMediaOverrides(queueHistory, { max: 4 }));
  contents.push({
    role: "user",
    parts: [
      {
        text:
          "[INSTRUÇÃO INTERNA, não é mensagem do cliente] Prepare o cadastro deste cliente para a fila de orçamentos da equipe. Responda SOMENTE com um JSON " +
          'neste formato: {"nome":"nome do cliente ou null","cidade":"cidade/local da obra ou null","resumo":"texto"}. ' +
          "No resumo (até 8 linhas curtas, em português) escreva: o produto/serviço que pediu, tudo que ele informou por escrito (medidas, quantidades, modelos, " +
          "se quer instalação, prazo, local da obra) e o que ele enviou (foto, vídeo, áudio, PDF ou projeto). Se ele mandou PDF, projeto ou foto e as medidas NÃO " +
          "estão escritas na conversa, diga: 'Cliente enviou o projeto/arquivo pelo WhatsApp; as medidas precisam ser conferidas no arquivo'. " +
          "Não invente nada que não esteja na conversa. NUNCA cite preço, valor ou estimativa. Não escreva nada fora do JSON.",
      },
    ],
  });
  const response = await generateContentResilient({
    contents,
    config: { systemInstruction: "Você organiza dados de atendimentos da Fast EPS (molduras em EPS e painel monolítico) para a equipe de orçamentos. Responda só com JSON válido.", maxOutputTokens: MAX_RESPONSE_TOKENS },
  }, { requireText: true });
  const raw = (response.text ?? "").trim();
  const match = raw.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]) as { nome?: unknown; cidade?: unknown; resumo?: unknown };
      const clean = (v: unknown) => (typeof v === "string" && v.trim() && v.trim().toLowerCase() !== "null" ? v.trim() : null);
      const resumo = clean(parsed.resumo);
      if (resumo) return { nome: clean(parsed.nome), cidade: clean(parsed.cidade), resumo };
    } catch {
      // cai no texto cru abaixo
    }
  }
  if (!raw) throw new Error("IA não retornou o resumo");
  return { nome: null, cidade: null, resumo: raw.replace(/```(?:json)?/g, "").trim().slice(0, 1500) };
}


/** Grava a qualificação (nota/prioridade/sinais), ajusta a temperatura do CRM e registra na linha do tempo quando a prioridade muda. */
export async function applyQualification(leadId: string, q: RegistrarQualificacaoArgs): Promise<void> {
  const priority = (PRIORITY_VALUES as readonly string[]).includes(q.prioridade) ? q.prioridade : "PESQUISANDO";
  const score = Math.max(0, Math.min(10, Math.round(Number(q.nota) || 0)));
  const clean = (v?: string) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 300) : null);
  const { previous } = await saveQualification({
    leadId,
    priority,
    score,
    summary: clean(q.resumo),
    deadline: clean(q.prazo),
    stage: clean(q.etapa),
    budget: clean(q.verba),
    decision: clean(q.decisao),
    quotes: clean(q.cotacao),
    resumeDate: clean(q.data_retomada),
    nextAction: clean(q.proxima_acao),
    callStatus: q.aceitou_ligacao && ["SIM", "NAO", "PENDENTE"].includes(q.aceitou_ligacao) ? q.aceitou_ligacao : null,
    callReason: clean(q.motivo_recusa),
    callPeriod: clean(q.periodo_ligacao),
    shortSummary: clean(q.resumo_curto),
  });
  await applyLeadUpdate(leadId, { temperature: temperatureFor(priority) });
  if (previous !== priority) {
    await recordActivity({ leadId, kind: "QUALIFICACAO", title: `Qualificação: ${priority} (${score}/10)`, detail: `${clean(q.resumo) ?? ""}\nPróxima ação: ${clean(q.proxima_acao) ?? "—"}` });
  }
}

/**
 * Garantia de que TODO lead ganha nota no CRM, mesmo que o modelo da conversa não chame a ferramenta: uma leitura separada da conversa
 * (só texto, leve) preenche prazo, etapa, verba, decisão e cotação e calcula a nota. Roda depois da resposta ao cliente.
 */
export async function qualifyFromConversation(lead: Lead): Promise<void> {
  const history = await getRecentMessages(lead.id, 40);
  const contents = buildChatHistory(history);
  contents.push({
    role: "user",
    parts: [
      {
        text:
          "[INSTRUÇÃO INTERNA, não é mensagem do cliente] Avalie a urgência deste lead pela conversa e responda SOMENTE com JSON: " +
          '{"prioridade":"QUENTE|MORNO|PLANEJANDO|PESQUISANDO","nota":0-10,"resumo":"o que quer, em uma frase","prazo":"...","etapa":"...","verba":"...","decisao":"...","cotacao":"...","data_retomada":"data ou sem data","proxima_acao":"o que o humano deve fazer","aceitou_ligacao":"SIM|NAO|PENDENTE (o cliente aceitou a ligação de 15 a 20 min combinada para quando o orçamento sair? PENDENTE se ainda não foi oferecida ou não respondeu)","motivo_recusa":"se não aceitou, por quê (ou null)","periodo_ligacao":"manhã/tarde/horário combinado (ou null)","resumo_curto":"UMA frase para a equipe, ex.: Bem interessado, aceitou a ligação (tarde), prazo de 30 dias"}. ' +
          "Pontue 0, 1 ou 2 por sinal (prazo: até 30 dias=2, 1 a 3 meses=1, mais de 3 meses/indefinido=0; etapa: pronto para receber=2, em andamento=1, não começou=0; " +
          "verba: definida=2, vai juntar/financiar=1, não sabe=0; decisão: decide sozinho=2, precisa de mais uma pessoa=1, vários decisores=0; " +
          "cotação: já tem projeto e medidas e está comparando=2, só coletando valores=1, sem projeto e sem medidas=0). Some tudo (0 a 10): 8-10 QUENTE, 5-7 MORNO, 3-4 PLANEJANDO, 0-2 PESQUISANDO. " +
          'Use "não perguntado" para o que a conversa não revelou. Foto ou projeto enviado não torna o lead quente. Não escreva nada fora do JSON.',
      },
    ],
  });
  const response = await generateContentResilient(
    { contents, config: { systemInstruction: "Você avalia a urgência de leads da Fast EPS (molduras e painel monolítico em EPS). Responda só com JSON válido.", maxOutputTokens: MAX_RESPONSE_TOKENS } },
    { requireText: true },
  );
  const match = (response.text ?? "").match(/\{[\s\S]*\}/);
  if (!match) throw new Error("avaliação sem JSON");
  const parsed = JSON.parse(match[0]) as Partial<RegistrarQualificacaoArgs>;
  if (!parsed.prioridade || parsed.nota === undefined) throw new Error("avaliação incompleta");
  await applyQualification(lead.id, parsed as RegistrarQualificacaoArgs);
}
