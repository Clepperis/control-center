"use client";
import { useEffect, useRef, useState } from "react";
import { PaperPlaneRight } from "@phosphor-icons/react";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
}
const DEMO_REPLY =
  "Demonstracijoje AI neatsako. Tikrame režime čia atsakytų modelis, žinodamas šios užduoties planą ir eigą.";

async function call<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error ?? "Pokalbio gauti nepavyko.");
  return value;
}
const demoKey = (taskId: string) => `cc-demo-task-chat:${taskId}`;
function readDemo(taskId: string): ChatMessage[] {
  try {
    return JSON.parse(localStorage.getItem(demoKey(taskId)) ?? "[]");
  } catch {
    return [];
  }
}

/**
 * The conversation behind a task. Live: the same conversation that produced
 * the plan, so the model knows the task. Demo: notes kept in this browser.
 */
export function TaskChat({
  taskId,
  conversationId,
  live,
}: {
  taskId: string;
  conversationId: string | null;
  live: boolean;
}) {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    const load =
      live && conversationId
        ? call<{ messages: ChatMessage[] }>(
            `/api/conversations/${conversationId}`,
          ).then((s) => s.messages)
        : Promise.resolve(readDemo(taskId));
    load
      .then((m) => {
        if (alive) setMessages(m);
      })
      .catch((e: Error) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [live, conversationId, taskId]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const value = text.trim();
    if (!value || busy) return;
    setBusy(true);
    setError("");
    try {
      if (live && conversationId) {
        const snapshot = await call<{ messages: ChatMessage[] }>("/api/chat", {
          conversationId,
          requestId: crypto.randomUUID(),
          text: value,
        });
        setMessages(snapshot.messages);
      } else {
        const next = [
          ...(messages ?? []),
          { id: crypto.randomUUID(), role: "user" as const, content: value },
          {
            id: crypto.randomUUID(),
            role: "assistant" as const,
            content: DEMO_REPLY,
          },
        ];
        setMessages(next);
        try {
          localStorage.setItem(demoKey(taskId), JSON.stringify(next));
        } catch {
          // Storage may be unavailable (private mode); the chat still works.
        }
      }
      setText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Išsiųsti nepavyko.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tc">
      <div className="tc-messages" aria-live="polite">
        {messages === null && !error ? (
          <p className="muted text-sm">Įkeliamas pokalbis…</p>
        ) : null}
        {messages?.length === 0 ? (
          <p className="tc-empty">
            Paklauskite apie šią užduotį, pvz. „Kodėl sustojo?“ arba „Pakeisk
            planą: pridėk sveikatos aplanką“.
          </p>
        ) : null}
        {messages?.map((m) => (
          <div key={m.id} className={`tc-bubble tc-${m.role}`}>
            {m.content}
          </div>
        ))}
        {busy ? <p className="muted text-sm">AI rašo…</p> : null}
        <div ref={end} />
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <form className="tc-composer" onSubmit={send}>
        <label className="sr-only" htmlFor={`tc-input-${taskId}`}>
          Žinutė apie šią užduotį
        </label>
        <textarea
          id={`tc-input-${taskId}`}
          className="input"
          rows={1}
          placeholder="Rašykite apie šią užduotį…"
          value={text}
          maxLength={4000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button
          className="button button-primary tc-send"
          disabled={busy || !text.trim()}
          aria-label="Siųsti"
        >
          <PaperPlaneRight size={16} weight="fill" />
        </button>
      </form>
    </div>
  );
}
