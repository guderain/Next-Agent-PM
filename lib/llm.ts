import { createOpenAI } from "@ai-sdk/openai";

export const llmProvider = createOpenAI({
  baseURL: process.env.OPENAI_BASE_URL,
  apiKey: process.env.OPENAI_API_KEY,
  compatibility: "compatible"
});

export function getDefaultModel() {
  return process.env.OPENAI_MODEL || "gpt-4o-mini";
}
