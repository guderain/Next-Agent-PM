import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { setAuthCookie, signAuthToken } from "@/lib/auth";

export async function POST(req: NextRequest) {
  const body = (await req.json()) as { email?: string; password?: string };
  const email = (body.email || "").trim().toLowerCase();
  const password = body.password || "";
  if (!email || !password) {
    return Response.json({ error: "email and password required" }, { status: 400 });
  }

  const demoEmail = (process.env.DEMO_USER_EMAIL || "demo@local.dev").toLowerCase();
  const demoPassword = process.env.DEMO_USER_PASSWORD || "12345678";
  if (email === demoEmail && password === demoPassword) {
    let user = await db.user.findUnique({ where: { email } });
    if (!user) {
      user = await db.user.create({
        data: {
          email,
          passwordHash: demoPassword
        }
      });
    }
    const token = await signAuthToken({ userId: user.id, email: user.email });
    setAuthCookie(token);
    return Response.json({ id: user.id, email: user.email });
  }

  const user = await db.user.findUnique({ where: { email } });
  if (!user || user.passwordHash !== password) {
    return Response.json({ error: "invalid credentials" }, { status: 401 });
  }
  const token = await signAuthToken({ userId: user.id, email: user.email });
  setAuthCookie(token);
  return Response.json({ id: user.id, email: user.email });
}
