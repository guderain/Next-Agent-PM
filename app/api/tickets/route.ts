import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";

export async function GET() {
  try {
    const user = await requireUser();
    const rows = await db.ticket.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 50
    });
    return Response.json(
      rows.map((r) => ({
        id: r.id,
        sessionId: r.sessionId,
        demand: r.demand,
        conclusion: r.conclusion,
        createdAt: r.createdAt
      }))
    );
  } catch {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
}
