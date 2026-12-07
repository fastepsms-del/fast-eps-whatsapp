import { describe, expect, it } from "vitest";
import { isWithinBusinessHours } from "./businessHours";
import type { BusinessHoursConfig } from "./config/types";

const config: BusinessHoursConfig = {
  timezone: "America/Sao_Paulo",
  startHour: 7,
  endHour: 18,
  daysOfWeek: [1, 2, 3, 4, 5, 6],
  outOfHoursNotice: "fora do horário",
};

describe("isWithinBusinessHours", () => {
  it("retorna true durante o horário comercial em um dia útil", () => {
    // Quarta-feira, 10:00 em São Paulo (UTC-3) -> 13:00 UTC
    const date = new Date("2026-01-14T13:00:00Z");
    expect(isWithinBusinessHours(config, date)).toBe(true);
  });

  it("retorna false antes das 7h", () => {
    // 06:59 em São Paulo -> 09:59 UTC
    const date = new Date("2026-01-14T09:59:00Z");
    expect(isWithinBusinessHours(config, date)).toBe(false);
  });

  it("retorna false às 18h em diante (limite exclusivo)", () => {
    // 18:00 em São Paulo -> 21:00 UTC
    const date = new Date("2026-01-14T21:00:00Z");
    expect(isWithinBusinessHours(config, date)).toBe(false);
  });

  it("retorna false aos domingos (não incluído em daysOfWeek)", () => {
    // Domingo, 10:00 em São Paulo -> 13:00 UTC
    const date = new Date("2026-01-18T13:00:00Z");
    expect(isWithinBusinessHours(config, date)).toBe(false);
  });

  it("retorna true no limite inferior (7h em ponto)", () => {
    const date = new Date("2026-01-14T10:00:00Z"); // 07:00 em São Paulo
    expect(isWithinBusinessHours(config, date)).toBe(true);
  });
});

describe("expediente da Fast EPS (7h30 às 17h, sábado até 12h)", () => {
  const real = { timezone: "America/Campo_Grande", startHour: 7.5, endHour: 17, saturdayEndHour: 12, daysOfWeek: [1, 2, 3, 4, 5, 6], outOfHoursNotice: "" };

  it("abre às 7h30 e fecha às 17h em dia útil", () => {
    expect(isWithinBusinessHours(real, new Date("2026-12-07T11:20:00Z"))).toBe(false); // seg 07:20 em MS
    expect(isWithinBusinessHours(real, new Date("2026-12-07T11:40:00Z"))).toBe(true); // seg 07:40
    expect(isWithinBusinessHours(real, new Date("2026-12-07T21:10:00Z"))).toBe(false); // seg 17:10
  });

  it("sábado fecha ao meio-dia e domingo fecha", () => {
    expect(isWithinBusinessHours(real, new Date("2026-12-12T15:30:00Z"))).toBe(true); // sáb 11:30
    expect(isWithinBusinessHours(real, new Date("2026-12-12T16:30:00Z"))).toBe(false); // sáb 12:30
    expect(isWithinBusinessHours(real, new Date("2026-12-13T15:00:00Z"))).toBe(false); // dom
  });
});
