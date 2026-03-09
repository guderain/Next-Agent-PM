"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useChat } from "@ai-sdk/react";

type TicketLite = {
  id: string;
  sessionId: string;
  demand: string;
  conclusion: string;
  createdAt: string;
};

type SessionLite = {
  id: string;
  title: string;
  updatedAt: string;
};

function textFromMessage(message: { parts?: Array<{ type: string; text?: string }> }) {
  return (message.parts ?? [])
    .filter((p) => p.type === "text")
    .map((p) => p.text ?? "")
    .join("");
}

export default function HomePage() {
  const [email, setEmail] = useState("demo@local.dev");
  const [password, setPassword] = useState("12345678");
  const [authed, setAuthed] = useState(false);

  const [input, setInput] = useState("");
  const [tickets, setTickets] = useState<TicketLite[]>([]);
  const [sessions, setSessions] = useState<SessionLite[]>([]);
  const [sessionId, setSessionId] = useState("");

  const { messages, sendMessage, status, setMessages } = useChat({ api: "/api/agent" });
  const loading = status === "submitted" || status === "streaming";

  const canSubmit = useMemo(() => authed && !!sessionId && input.trim().length > 5 && !loading, [authed, sessionId, input, loading]);

  const checkAuth = async () => {
    const res = await fetch("/api/auth/me");
    setAuthed(res.ok);
  };

  const fetchSessions = async () => {
    const res = await fetch("/api/sessions");
    if (!res.ok) return;
    const data = (await res.json()) as SessionLite[];
    setSessions(data);
    if (!sessionId && data[0]?.id) setSessionId(data[0].id);
  };

  const fetchTickets = async () => {
    const res = await fetch("/api/tickets");
    if (!res.ok) return;
    const data = (await res.json()) as TicketLite[];
    setTickets(data);
  };

  useEffect(() => {
    void checkAuth();
  }, []);

  useEffect(() => {
    if (!authed) return;
    void fetchSessions();
    void fetchTickets();
  }, [authed]);

  const login = async (e: FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password })
    });
    if (!res.ok) {
      alert("登录失败");
      return;
    }
    setAuthed(true);
    await fetchSessions();
    await fetchTickets();
  };

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setAuthed(false);
    setSessions([]);
    setSessionId("");
    setTickets([]);
    setMessages([]);
  };

  const createSession = async () => {
    const title = prompt("会话名称", "新会话") || "新会话";
    const res = await fetch("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title })
    });
    if (!res.ok) return;
    const row = (await res.json()) as SessionLite;
    setSessions((prev) => [row, ...prev]);
    setSessionId(row.id);
    setMessages([]);
  };

  const submitDemand = async (e: FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || !sessionId || loading) return;
    setInput("");
    await sendMessage(
      { text },
      {
        body: { sessionId }
      } as any
    );
    setTimeout(() => {
      void fetchTickets();
      void fetchSessions();
    }, 1000);
  };

  const exportTicket = async (id: string) => {
    const url = `/api/tickets/export?ticketId=${encodeURIComponent(id)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  return (
    <main className="container">
      <h1>Next Agent PM</h1>
      <p className="muted">Redis + PostgreSQL + Milvus | 登录鉴权 | 多用户多会话隔离 | trim + rolling summary + budget</p>

      {!authed ? (
        <section className="card" style={{ maxWidth: 520 }}>
          <h3 style={{ marginTop: 0 }}>登录</h3>
          <form onSubmit={login}>
            <input className="input" style={{ minHeight: 42 }} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="邮箱" />
            <div style={{ height: 8 }} />
            <input className="input" style={{ minHeight: 42 }} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="密码" />
            <div style={{ marginTop: 10 }}>
              <button className="button" type="submit">登录</button>
            </div>
          </form>
        </section>
      ) : (
        <section className="grid" style={{ marginTop: 12 }}>
          <div className="card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <div>
                <strong>当前会话：</strong>
                <select value={sessionId} onChange={(e) => { setSessionId(e.target.value); setMessages([]); }}>
                  <option value="">请选择</option>
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>{s.title}</option>
                  ))}
                </select>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="button" type="button" onClick={createSession}>新建会话</button>
                <button className="button" type="button" onClick={logout}>退出</button>
              </div>
            </div>

            <form onSubmit={submitDemand} style={{ marginTop: 12 }}>
              <textarea
                className="input"
                placeholder="示例：做一个优惠券中心，支持发券、领券、核销、过期提醒和运营看板。"
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
              <div style={{ marginTop: 10, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span className="muted">建议至少 20 字，包含目标、范围、约束。</span>
                <button className="button" disabled={!canSubmit} type="submit">
                  {loading ? "Agent 处理中..." : "开始拆解"}
                </button>
              </div>
            </form>

            <div style={{ marginTop: 16 }}>
              {messages.map((m) => (
                <div className="msg" key={m.id}>
                  <div className="q">{m.role === "user" ? "你" : "Agent"}</div>
                  <div className="a">{textFromMessage(m) || "..."}</div>
                </div>
              ))}
            </div>
          </div>

          <aside className="card">
            <h3 style={{ marginTop: 0 }}>任务单</h3>
            <div className="list">
              {tickets.length === 0 ? <div className="muted">暂无记录</div> : null}
              {tickets.map((t) => (
                <div className="list-item" key={t.id}>
                  <div style={{ fontWeight: 600 }}>{t.demand}</div>
                  <div style={{ marginTop: 6 }}>{t.conclusion}</div>
                  <div className="muted" style={{ marginTop: 6 }}>
                    {new Date(t.createdAt).toLocaleString()} | {t.id}
                  </div>
                  <div style={{ marginTop: 8 }}>
                    <button className="button" onClick={() => exportTicket(t.id)}>导出任务单</button>
                  </div>
                </div>
              ))}
            </div>
          </aside>
        </section>
      )}
    </main>
  );
}
