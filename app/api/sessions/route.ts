import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";

export async function GET() {
  try {
    const user = await requireUser();
    const rows = await db.chatSession.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
      take: 50
    });
    return Response.json(rows);
  } catch {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const body = (await req.json()) as { title?: string };
    const title = (body.title || "新会话").slice(0, 80);
    const row = await db.chatSession.create({ data: { userId: user.id, title } });
    return Response.json(row);
  } catch {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
}
