import { UIMessage, generateText } from "ai";
import { openai } from "@ai-sdk/openai";
import { db } from "./db";
import { safeRedisGet, safeRedisSet } from "./redis";
import { sanitizeUntrustedText } from "./safety";
import { searchSessionMemory, upsertSessionSummaryToMilvus } from "./milvus";

type GovernedResult = {
  messages: UIMessage[];
  summary: string;
};

const CFG = {
  trimTurns: 12,
  maxCharsPerMessage: 1400,
  budgetChars: 7000,
  summaryTtlSec: 24 * 60 * 60
};

function textFromMessage(m: UIMessage): string {
  return (m.parts ?? [])
    .filter((p) => p.type === "text")
    .map((p) => p.text ?? "")
    .join(" ")
    .trim();
}

function normalizeForPrompt(text: string, maxChars: number): string {
  const cleaned = sanitizeUntrustedText(text || "");
  return cleaned.length > maxChars ? `${cleaned.slice(0, maxChars)}...` : cleaned;
}

function trimMessages(messages: UIMessage[]): UIMessage[] {
  const start = Math.max(0, messages.length - CFG.trimTurns);
  return messages.slice(start);
}

function applyBudget(messages: UIMessage[], budget = CFG.budgetChars): UIMessage[] {
  const picked: UIMessage[] = [];
  let left = budget;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    const text = normalizeForPrompt(textFromMessage(msg), CFG.maxCharsPerMessage);
    if (!text) continue;
    if (text.length > left) continue;
    picked.push({ ...msg, parts: [{ type: "text", text }] });
    left -= text.length;
    if (left <= 0) break;
  }
  return picked.reverse();
}

async function rollingSummary(args: {
  userId: string;
  sessionId: string;
  currentMessages: UIMessage[];
}): Promise<string> {
  const key = `summary:${args.userId}:${args.sessionId}`;
  const cached = await safeRedisGet(key);
  if (cached) return cached;

  const latestMessages = await db.chatMessage.findMany({
    where: { userId: args.userId, sessionId: args.sessionId },
    orderBy: { createdAt: "desc" },
    take: 20
  });
  const historyText = latestMessages
    .reverse()
    .map((m) => `${m.role}: ${normalizeForPrompt(m.content, 600)}`)
    .join("\n");
  const nowText = args.currentMessages
    .map((m) => `${m.role}: ${normalizeForPrompt(textFromMessage(m), 600)}`)
    .join("\n");

  if (!historyText && !nowText) return "";

  try {
    const model = openai(process.env.OPENAI_MODEL || "gpt-4o-mini");
    const out = await generateText({
      model,
      temperature: 0.1,
      system:
        "You are a conversation summarizer. Summarize goals, constraints, unresolved items, and key terms in concise Chinese under 200 chars.",
      prompt: `history:\n${historyText}\n\nwindow:\n${nowText}`
    });
    const summary = normalizeForPrompt(out.text, 500);
    if (summary) {
      await safeRedisSet(key, summary, CFG.summaryTtlSec);
      await db.chatSession.update({ where: { id: args.sessionId }, data: { summary } });
      await upsertSessionSummaryToMilvus({
        userId: args.userId,
        sessionId: args.sessionId,
        content: summary
      });
    }
    return summary;
  } catch {
    return "";
  }
}

export async function buildGovernedContext(args: {
  userId: string;
  sessionId: string;
  incomingMessages: UIMessage[];
}): Promise<GovernedResult> {
  const trimmed = trimMessages(args.incomingMessages);
  const summary = await rollingSummary({
    userId: args.userId,
    sessionId: args.sessionId,
    currentMessages: trimmed
  });

  const query = textFromMessage(trimmed[trimmed.length - 1] ?? ({ role: "user", parts: [] } as UIMessage));
  const mem = await searchSessionMemory({ userId: args.userId, sessionId: args.sessionId, query, topK: 2 });

  const injected: UIMessage[] = [];
  if (summary) {
    injected.push({
      id: `summary-${Date.now()}`,
      role: "system",
      parts: [{ type: "text", text: `会话滚动摘要: ${summary}` }]
    } as UIMessage);
  }
  if (mem.length) {
    injected.push({
      id: `memory-${Date.now()}`,
      role: "system",
      parts: [{ type: "text", text: `会话记忆检索:\n${mem.join("\n")}` }]
    } as UIMessage);
  }

  const budgeted = applyBudget([...injected, ...trimmed], CFG.budgetChars);
  return { messages: budgeted, summary };
}
