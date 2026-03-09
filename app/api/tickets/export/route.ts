import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";

function asMarkdown(ticket: {
  id: string;
  demand: string;
  tasksJson: string;
  risksJson: string;
  estimateJson: string;
  conclusion: string;
  createdAt: Date;
}) {
  const tasks = JSON.parse(ticket.tasksJson || "[]") as Array<Record<string, unknown>>;
  const risks = JSON.parse(ticket.risksJson || "[]") as Array<Record<string, unknown>>;
  const estimate = JSON.parse(ticket.estimateJson || "{}") as Record<string, unknown>;

  return [
    `# 任务单 ${ticket.id}`,
    "",
    `- 创建时间: ${ticket.createdAt.toISOString()}`,
    `- 需求: ${ticket.demand}`,
    "",
    "## 功能拆解",
    ...tasks.map((t, idx) => `${idx + 1}. [${t.module}] ${t.item} | owner=${t.owner} | complexity=${t.complexity}`),
    "",
    "## 风险清单",
    ...risks.map((r, idx) => `${idx + 1}. (${r.level}) ${r.title} -> ${r.mitigation}`),
    "",
    "## 工时估算",
    `- frontendDays: ${estimate.frontendDays ?? "-"}`,
    `- backendDays: ${estimate.backendDays ?? "-"}`,
    `- testingDays: ${estimate.testingDays ?? "-"}`,
    `- totalDays: ${estimate.totalDays ?? "-"}`,
    "",
    "## 结论",
    ticket.conclusion,
    ""
  ].join("\n");
}

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const ticketId = req.nextUrl.searchParams.get("ticketId") || "";
    if (!ticketId) {
      return Response.json({ error: "ticketId required" }, { status: 400 });
    }
    const row = await db.ticket.findFirst({ where: { id: ticketId, userId: user.id } });
    if (!row) {
      return Response.json({ error: "ticket not found" }, { status: 404 });
    }
    const md = asMarkdown(row);
    return new Response(md, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename=ticket-${row.id}.md`
      }
    });
  } catch {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
}
