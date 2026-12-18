# Cronograma do cliente entre o contato e o orçamento (dia 0 a 4)

Objetivo: o cliente não ficar ocioso enquanto o orçamento é feito (1 a 5 dias). Cada mensagem serve para qualquer cliente (nada individual),
é verdadeira e curta. Alterna mensagens **passivas** (não precisa responder) e **interativas** (pode responder) e todas funcionam sozinhas.

## Cronograma (versão 2: sem promessa de 3D, conversa marcada só depois do orçamento)

| Dia | Mensagem | Tipo | Se responde | Se não responde |
|---|---|---|---|---|
| 0 (na hora) | "Recebi tudo, [Nome]. O orçamento tem prazo de 1 a 4 dias. Assim que sair, a gente te liga por 15 a 20 minutos pra explicar tudo direitinho. Qual horário fica melhor pra você: [10h] ou [15h]?" | Interativa | Escolheu ou sugeriu outro horário: IA confirma "Marcado, [dia, hora]" | Não insiste; dia 1 e dia 3 retomam o horário |
| 1 (9h30–11h30) | Vídeo institucional único (30–45 s): "Pra você chegar na conversa já conhecendo a gente." | **Passiva** | Conversa normal | Nada a fazer |
| 2 (9h30–11h30) | Quiz de 1 pergunta (só para quem já respondeu algo). "O isopor da moldura é o mesmo da caixa de eletrodoméstico? 1) É igual 2) Mesmo material, mas a resistência vem da tela e da argamassa 3) Não tem nada a ver." | Interativa, opcional | IA explica a resposta | Sem "viu?"; o dia 3 entrega a resposta |
| 3 (13h30–15h30) | "Seu orçamento sai [amanhã / dia X]. Assim que sair, te ligo, como combinamos. Quiz de ontem: a certa era a 2. Leva estas 3 perguntas pra qualquer fornecedor, a gente inclusive: 1) tem tela e argamassa? 2) qual a garantia por escrito? 3) quem instala e em quanto tempo?" Para quem ficou calado: "Posso te chamar assim que o orçamento sair? Responde 👍" | **Passiva** | Conversa normal | Segue para o orçamento |
| Dia do orçamento | Orçamento + 2 horários de conversa de 15–20 min em até 2 dias úteis (mesmo dia se for quente). Ex.: orçamento na segunda, conversa quarta ou quinta. | Entrega | IA marca o horário e lembra no dia anterior | Playbook pós-orçamento |

Obs.: o 3D não é prometido no dia 0 (nem todo cliente precisa; quem não sabe o que quer recebe o 3D na hora certa).

## A ligação é combinada na ÚLTIMA PARTE DA CONVERSA (não numa mensagem à parte)
Quando o cliente já mandou tudo e a IA terminou as perguntas leves, ela fecha a coleta com UMA mensagem: confirma que anotou, dá o dia provável do orçamento e explica as vantagens da
ligação de 15–20 min sem empurrar (ver o orçamento item por item, ajustar na hora sem ir e voltar por mensagem, tirar dúvida técnica com quem entende, sair sabendo a data de produção) e pergunta o horário.
Exemplo: "Anotei tudo! O orçamento tem prazo de 1 a 4 dias. Assim que sair, te ligo uns 15 min: você vê item por item, ajusta o que quiser na hora e já sai sabendo a data de produção. Qual horário costuma ser melhor pra você, 10h ou 15h?"
O horário escolhido é gravado nas notas do lead ("Ligação marcada: ..."). Os horários oferecidos vêm da variável CALL_SLOT_OPTIONS (padrão 10h,15h).

## Ligação como prioridade (decidida no dia 0)
Objetivo: levar TODO cliente para a conversa de 15–20 min, onde se entende a objeção real, ajusta o orçamento na prática e se tenta fechar. A IA não oferece "só por mensagem".
- O dia da ligação é fixo (o dia em que o orçamento sai); o cliente escolhe só o horário (2 opções, ou outro que ele sugerir).
- **Escolheu/sugeriu horário:** "Marcado, [dia, hora]." O CRM avisa o responsável (Tony/Gilmar) e lembra antes da ligação.
- **"Não tenho horário / estou corrido":** uma tentativa de contorno: "Entendo! São só 15 minutos. Algum horário menos ruim, no almoço ou no fim do dia?"
- **Recusou de novo ou deixou claro que não quer ligação:** respeita, "Tranquilo, seguimos por aqui por mensagem", e marca no lead como "só mensagem".
- **Não respondeu:** dia 1 e dia 3 retomam o horário; no dia do orçamento a IA pergunta uma vez: "Qual horário hoje pra eu te ligar?"; sem resposta, segue por mensagem.
- No máximo 2 tentativas por pessoa. Insistir além disso vira pressão.
- Na mensagem INICIAL o prazo é sempre "1 a 4 dias" (nunca "amanhã", porque ainda não se sabe). Só nas mensagens dos dias 3 e 4, quando a data já é certa, se diz "sai amanhã" ou o dia. A ligação acontece no dia em que o orçamento sair.

## Horários de envio (pacatos)
- Só segunda a sexta, em janelas tranquilas (Campo Grande): **9h30–11h30**, **13h30–15h45** e **18h30–20h**. Evitar o fim do expediente (cerca de 16h às 18h), o começo da manhã e o fim de semana.
- Rotina diária do sistema: roda às 10h (pode variar até 11h). A janela da noite só funciona com um agendador externo gratuito (ex.: cron-job.org) chamando a rotina. Janelas configuráveis por `FOLLOWUP_WINDOWS`.
- Medir leitura e resposta por janela e ajustar com os dados.

## Regras
- Máximo 4 mensagens em 4 dias (3 para quem ficou calado), só em dia útil, nunca com o cliente conversando há menos de 2 horas, nunca "viu?" nem lembrete de mensagem ignorada.
- Se o cliente escrever em qualquer ponto: a sequência para e a IA responde com o contexto. Pediu preço/desconto/visita, disse "vou fechar" ou nota ≥ 8: passa para o humano em até 1 hora.
- Se o orçamento sair antes: manda na hora, mantém a conversa marcada e cancela o resto.
- Se atrasar além do combinado: "Passei do dia que combinei, desculpa. O seu sai amanhã até meio-dia. Posso mover a nossa conversa pra [dia]?"
- Se disser que não quer: parar, agradecer, registrar o motivo.
- Banco de reserva (nunca repetir): vídeo institucional, cartão das 3 perguntas, carrossel de obras ou prints de elogios (com autorização), resposta do quiz.
- Equipe: fila de orçamentos ordenada pela nota de urgência (quente primeiro). Meta: orçamento em até 48 h, simples no mesmo dia.
- Nada de truque enganoso, escassez inventada ou conteúdo de terceiros.

## Métricas
- Resposta por mensagem, leitura ("lido" do WhatsApp), horário escolhido, conferência marcada e realizada, tempo até o orçamento, fechamento por coorte (semanas com a sequência x semanas sem).
- Diagnóstico: não lido = horário/volume; lido sem resposta = conteúdo ou pedido fraco; respondeu e não marcou = convite ruim; comparar vídeo x texto no mesmo horário = formato.

## Falta antes de usar
- Vídeo institucional (ou roteiro de 40 s).
- Horários livres das conferências de 15 min e o prazo prometido no dia 0.
- Confirmar fatos: EPS é só o molde e a resistência vem da argamassa + tela; garantia por escrito (hoje 5 anos); 3 perguntas verdadeiras para a Fast.
- Carrossel de obras / prints de elogios com autorização.
- Quem aparece, se houver vídeo de pessoa.
