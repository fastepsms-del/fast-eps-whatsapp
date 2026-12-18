# Cronograma do cliente entre o contato e o orçamento (dia 0 a 4)

Objetivo: o cliente não ficar ocioso enquanto o orçamento é feito (1 a 5 dias). Cada mensagem serve para qualquer cliente (nada individual),
é verdadeira e curta. Alterna mensagens **passivas** (não precisa responder) e **interativas** (pode responder) e todas funcionam sozinhas.

## Cronograma (versão 2: sem promessa de 3D, conversa marcada só depois do orçamento)

| Dia | Mensagem | Tipo | Se responde | Se não responde |
|---|---|---|---|---|
| 0 (na hora) | "Recebi tudo, [Nome]. Seu orçamento chega [amanhã / quinta, dia X]. Assim que eu te enviar, posso te ligar por 15 a 20 minutos pra explicar tudo e alinhar os detalhes? Se preferir só por mensagem, sem problema." | Interativa | "Pode ligar" -> liga no dia do orçamento. "Prefiro mensagem" -> segue só por mensagem | Não insiste; no dia do orçamento a IA pergunta de novo uma vez |
| 1 (9h30–11h) | Vídeo institucional único (30–45 s): "Pra você chegar na conversa já conhecendo a gente." | **Passiva** | Conversa normal | Nada a fazer |
| 2 (9h30–11h) | Quiz de 1 pergunta (só para quem já respondeu algo). "O isopor da moldura é o mesmo da caixa de eletrodoméstico? 1) É igual 2) Mesmo material, mas a resistência vem da tela e da argamassa 3) Não tem nada a ver." | Interativa, opcional | IA explica a resposta | Sem "viu?"; o dia 3 entrega a resposta |
| 3 (14h–16h) | "Seu orçamento sai [amanhã/dia]. Quando sair, já te mando 2 horários pra conversa. Quiz de ontem: a certa era a 2. Leva estas 3 perguntas pra qualquer fornecedor, a gente inclusive: 1) tem tela e argamassa? 2) qual a garantia por escrito? 3) quem instala e em quanto tempo?" Para quem ficou calado: "Posso te chamar assim que o orçamento sair? Responde 👍" | **Passiva** | Conversa normal | Segue para o orçamento |
| Dia do orçamento | Orçamento + 2 horários de conversa de 15–20 min em até 2 dias úteis (mesmo dia se for quente). Ex.: orçamento na segunda, conversa quarta ou quinta. | Entrega | IA marca o horário e lembra no dia anterior | Playbook pós-orçamento |

Obs.: o 3D não é prometido no dia 0 (nem todo cliente precisa; quem não sabe o que quer recebe o 3D na hora certa).

## Preferência de contato (decidida no dia 0)
- **Quer ligação:** quando o orçamento sai, o CRM avisa o responsável (Tony/Gilmar) para ligar NO MESMO DIA, 15 a 20 min. A ligação cobre explicar, ajustar na prática e tentar fechar.
- **Prefere mensagem:** não liga. A conversa de explicação e o fechamento seguem por mensagem (e áudio, se ele quiser).
- **Não respondeu:** no dia do orçamento a IA pergunta uma vez: "Posso te ligar hoje pra explicar?". Sem resposta, vai por mensagem.
- O dia 0 dá uma data real (a IA calcula pelo tipo de pedido: simples = amanhã; mais trabalhado = até o dia 4), nunca "até X dias úteis" vago.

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
