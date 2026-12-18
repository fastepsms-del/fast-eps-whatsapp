/**
 * Janelas "pacatas" para mandar follow-up automático (horário de Campo Grande, UTC-4): quando o cliente costuma estar com o celular na mão
 * e sem pressa. Evita começo do expediente, almoço corrido e, principalmente, o fim do expediente (aprox. 16h às 18h), quando a pessoa está saindo do serviço. À noite (a partir das 18h30) volta a ser horário tranquilo.
 * Segunda a sexta. Dá para mudar por variável: FOLLOWUP_WINDOWS="9:30-11:30,13:30-15:45,18:30-20:00".
 */
const DEFAULT_WINDOWS = "9:30-11:30,13:30-15:45,18:30-20:00";

function parseWindows(): Array<[number, number]> {
  return (process.env.FOLLOWUP_WINDOWS ?? DEFAULT_WINDOWS)
    .split(",")
    .map((part) => part.trim().split("-"))
    .map(([from, to]) => {
      const toMinutes = (v?: string) => {
        const [h, m] = (v ?? "").split(":").map((n) => Number(n));
        return Number.isFinite(h) ? (h as number) * 60 + (Number.isFinite(m) ? (m as number) : 0) : NaN;
      };
      return [toMinutes(from), toMinutes(to)] as [number, number];
    })
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
}

export function isCalmSendWindow(now: Date = new Date()): boolean {
  const local = new Date(now.getTime() - 4 * 3_600_000); // Campo Grande, sem horário de verão
  const day = local.getUTCDay(); // 0 domingo ... 6 sábado
  if (day === 0 || day === 6) return false;
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  return parseWindows().some(([from, to]) => minutes >= from && minutes <= to);
}
