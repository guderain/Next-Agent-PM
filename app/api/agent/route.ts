import {
  convertToCoreMessages,
  createDataStreamResponse,
  formatDataStreamPart,
  generateText,
  streamText,
  UIMessage
} from "ai";
import { NextRequest } from "next/server";
import { demandSchema } from "@/lib/schemas";
import { createAgentTools, systemPrompt } from "@/lib/agent";
import { buildGovernedContext } from "@/lib/context";
import { auditInput, promptInjectionGuardInstruction } from "@/lib/safety";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getDefaultModel, llmProvider } from "@/lib/llm";

export const maxDuration = 60;

function isThirdPartyProxy(baseURL?: string): boolean {
  if (!baseURL) return false;
  try {
    const host = new URL(baseURL).hostname.toLowerCase();
    return host !== "api.openai.com";
  } catch {
    return true;
  }
}

function latestText(messages: UIMessage[]): string {
  const latest = messages[messages.length - 1];
  return (latest?.parts ?? [])
    .filter((p) => p.type === "text")
    .map((p) => p.text ?? "")
    .join(" ")
    .trim();
}

function looksLikeProviderError(text: string): boolean {
  const t = text.toLowerCase();
  return (
    t.includes("an error occurred") ||
    t.includes("provider error") ||
    t.includes("model error") ||
    t.includes("服务不可用") ||
    t.includes("请求失败")
  );
}

function fallbackTicketPayload(demand: string, answer: string) {
  const conclusion =
    looksLikeProviderError(answer)
      ? "模型服务当前异常，已创建降级任务单。建议稍后重试并检查模型可用性。"
      : answer.slice(0, 1200);

  return {
    demand,
    tasksJson: JSON.stringify([
      {
        module: "需求拆解",
        item: "补齐业务边界与验收标准",
        owner: "PM",
        complexity: "M",
        output: "需求澄清文档"
      },
      {
        module: "技术实现",
        item: "完成核心功能开发与联调",
        owner: "全栈",
        complexity: "L",
        output: "可发布版本"
      }
    ]),
    risksJson: JSON.stringify([
      {
        level: "medium",
        title: "模型或依赖服务不稳定",
        mitigation: "增加降级路径、重试与告警"
      }
    ]),
    estimateJson: JSON.stringify({
      frontendDays: 1.5,
      backendDays: 1.5,
      testingDays: 1.0,
      totalDays: 4.0
    }),
    conclusion
  };
}

async function ensureTicketFallback(args: {
  userId: string;
  sessionId: string;
  demand: string;
  answer: string;
  draftTicketId?: string;
}) {
  const payload = fallbackTicketPayload(args.demand, args.answer);
  if (args.draftTicketId) {
    await db.ticket.update({
      where: { id: args.draftTicketId },
      data: {
        demand: payload.demand,
        tasksJson: payload.tasksJson,
        risksJson: payload.risksJson,
        estimateJson: payload.estimateJson,
        conclusion: payload.conclusion
      }
    });
    return;
  }

  await db.ticket.create({
    data: {
      userId: args.userId,
      sessionId: args.sessionId,
      demand: payload.demand,
      tasksJson: payload.tasksJson,
      risksJson: payload.risksJson,
      estimateJson: payload.estimateJson,
      conclusion: payload.conclusion
    }
  });
}

export async function POST(req: NextRequest) {
  let user;
  try {
    user = await requireUser();
  } catch {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = (await req.json()) as { messages?: UIMessage[]; sessionId?: string };
  const messages = body.messages ?? [];
  const sessionId = (body.sessionId || "").trim();
  if (!sessionId) {
    return Response.json({ error: "sessionId required" }, { status: 400 });
  }

  const session = await db.chatSession.findFirst({
    where: { id: sessionId, userId: user.id }
  });
  if (!session) {
    return Response.json({ error: "session not found" }, { status: 404 });
  }

  const demand = latestText(messages);
  const parsed = demandSchema.safeParse({ demand });
  if (!parsed.success) {
    return new Response("需求描述太短，请补充目标、范围和期望输出。", { status: 400 });
  }

  const inputAudit = auditInput(parsed.data.demand, 4);
  if (inputAudit.blocked) {
    return new Response(inputAudit.message, { status: 400 });
  }

  await db.chatMessage.create({
    data: {
      userId: user.id,
      sessionId,
      role: "user",
      content: parsed.data.demand
    }
  });

  const governed = await buildGovernedContext({
    userId: user.id,
    sessionId,
    incomingMessages: messages
  });

  // Force persistence: create a draft ticket before model call.
  const draftTicket = await db.ticket.create({
    data: {
      userId: user.id,
      sessionId,
      demand: parsed.data.demand,
      tasksJson: "[]",
      risksJson: "[]",
      estimateJson: JSON.stringify({
        frontendDays: 0,
        backendDays: 0,
        testingDays: 0,
        totalDays: 0
      }),
      // Default to a usable fallback conclusion. Successful tool execution will overwrite it.
      conclusion: "模型服务当前异常，已创建降级任务单。建议稍后重试并检查模型可用性。"
    }
  });

  const modelInput = {
    model: llmProvider(getDefaultModel()),
    system: `${promptInjectionGuardInstruction()}\n${systemPrompt}`,
    messages: convertToCoreMessages(governed.messages),
    tools: createAgentTools({ userId: user.id, sessionId, draftTicketId: draftTicket.id }),
    toolChoice: "auto" as const,
    temperature: 0.2
  };

  const persistAssistantResult = async (text: string) => {
    if (!text?.trim()) return;
    await db.chatMessage.create({
      data: {
        userId: user.id,
        sessionId,
        role: "assistant",
        content: text
      }
    });
    await db.chatSession.update({
      where: { id: sessionId },
      data: {
        title: session.title === "新会话" ? parsed.data.demand.slice(0, 24) : session.title,
        summary: governed.summary || session.summary
      }
    });
    await ensureTicketFallback({
      userId: user.id,
      sessionId,
      demand: parsed.data.demand,
      answer: text,
      draftTicketId: draftTicket.id
    });
  };

  const runNonStreamOnce = async () => {
    const out = await generateText(modelInput);
    const answer = (out.text || "").trim();
    return answer || "模型服务当前异常，已创建降级任务单。建议稍后重试并检查模型可用性。";
  };

  if (isThirdPartyProxy(process.env.OPENAI_BASE_URL)) {
    try {
      const answer = await runNonStreamOnce();
      await persistAssistantResult(answer);
      return createDataStreamResponse({
        execute: async (dataStream) => {
          dataStream.write(formatDataStreamPart("text", answer));
        }
      });
    } catch (error) {
      console.error("[agent.nonstream.retry.error]", {
        message: error instanceof Error ? error.message : String(error),
        sessionId,
        userId: user.id
      });
      const fallback = "模型调用异常，已创建降级任务单。请稍后重试。";
      await db.ticket.update({
        where: { id: draftTicket.id },
        data: { conclusion: fallback }
      });
      return createDataStreamResponse({
        execute: async (dataStream) => {
          dataStream.write(formatDataStreamPart("text", fallback));
        }
      });
    }
  }

  const result = streamText({
    ...modelInput,
    onError: ({ error }) => {
      // Surface provider failures in server logs for easier diagnosis.
      console.error("[agent.provider.error]", {
        message: error instanceof Error ? error.message : String(error),
        sessionId,
        userId: user.id
      });
      void db.ticket.update({
        where: { id: draftTicket.id },
        data: {
          conclusion: "模型调用异常，已创建降级任务单。请稍后重试。"
        }
      });
    },
    onFinish: async ({ text }) => {
      await persistAssistantResult(text || "");
    }
  });

  return result.toDataStreamResponse();
}
