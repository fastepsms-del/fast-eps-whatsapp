# Regras de orçamento (molduras) — para a IA e para o sistema

## 1. Metro linear: sempre para o próximo metro inteiro
A máquina de corte trabalha em 1 metro e não corta meio metro. Todo número quebrado **sobe para o próximo inteiro, só um a mais**:

| Cliente informou | Considerar |
|---|---|
| 7,5 m | 8 m |
| 8,2 m | 9 m |
| 8,5 m | 9 m |
| 8,75 m | 9 m |
| 9,1 m / 9,15 m | 10 m |
| 9,5 m | 10 m |
| 8 m (inteiro) | 8 m |

Vale para cada item do orçamento. A regra está aplicada **no código** (função `roundUpLinearMeters`), antes de validar e de enviar ao sistema de orçamentos, e também no prompt da IA (ela avisa o cliente em uma frase quando arredonda). A observação enviada ao sistema registra "arredondado de X para Y".

## 2. Marquise: considerar o lado menor
Quando o cliente pedir marquise e passar dois lados (ex.: 3 x 5 m), a metragem linear é o **lado menor**. O lado maior é o que fica encostado na parede. Só usar o maior se o cliente disser claramente que é isso. A IA anota nas observações qual lado considerou ("marquise: considerado o lado menor, 3 m") para a equipe conferir; se vier só uma medida, pergunta se é o lado menor.

(A regra da marquise está no prompt da IA; ela não é calculada por código, porque o sistema não sabe pelo item que é marquise.)
