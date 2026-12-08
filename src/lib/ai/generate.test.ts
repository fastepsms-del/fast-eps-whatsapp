import { describe, expect, it } from "vitest";
import { isRetryableAiError } from "./generate";

describe("isRetryableAiError", () => {
  it("reconhece sobrecarga e limite do Gemini como passageiros", () => {
    expect(isRetryableAiError(new Error('ApiError: {"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}'))).toBe(true);
    expect(isRetryableAiError({ status: 429, message: "quota" })).toBe(true);
    expect(isRetryableAiError(new Error("fetch failed"))).toBe(true);
  });

  it("não repete erro definitivo", () => {
    expect(isRetryableAiError({ status: 400, message: "invalid argument" })).toBe(false);
    expect(isRetryableAiError(new Error("model not found"))).toBe(false);
  });
});

import { modelOrder } from "./generate";

describe("modelOrder", () => {
  it("usa o 3.5 flash como preferido e mantém os outros como reserva, sem repetir", () => {
    const order = modelOrder();
    expect(order[0]).toBe("gemini-3.5-flash");
    expect(new Set(order).size).toBe(order.length);
    expect(order).toContain("gemini-3.1-flash-lite");
  });
});
