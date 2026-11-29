import { GoogleGenerativeAI } from "@google/generative-ai";
import env from "../../config/env.js";
import logger from "../../config/logger.js";

const REQUEST_TIMEOUT_MS = 5000;

if (env.geminiApiKey && !env.geminiModel) {
  logger.warn("GEMINI_MODEL is required with GEMINI_API_KEY. Using rule-based summaries.");
}

const isJsonObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export async function generateGeminiJson(feature, prompt, isValid = isJsonObject) {
  if (!env.geminiApiKey || !env.geminiModel) return null;

  try {
    const client = new GoogleGenerativeAI(env.geminiApiKey);
    const model = client.getGenerativeModel({
      model: env.geminiModel,
      generationConfig: { responseMimeType: "application/json" },
    });
    const { response } = await model.generateContent(prompt, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const value = JSON.parse(response.text());
    if (!isValid(value)) throw new Error("Unexpected Gemini response");
    return value;
  } catch (error) {
    // SDK errors can include request details. Keep provider text out of logs.
    const status = Number.isInteger(error?.status) ? error.status : undefined;
    logger.warn({ event: "GEMINI_FALLBACK", feature, status }, "Using rule-based AI fallback");
    return null;
  }
}
