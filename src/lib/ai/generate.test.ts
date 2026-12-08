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
