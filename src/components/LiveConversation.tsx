"use client";

import { useEffect, useRef, useState } from "react";
import type { ClientMessage } from "@/lib/conversation/clientMessage";
import { MessageBubble, formatDayLabel } from "./MessageBubble";

const POLL_INTERVAL_MS = 4000;

function signature(messages: ClientMessage[]): string {
  return messages.map((m) => `${m.id}:${m.status}`).join("|");
}

/** Conversa que se atualiza sozinha: busca as mensagens a cada poucos segundos e rola para o fim quando chega algo novo. */
export function LiveConversation({ leadId, initialMessages }: { leadId: string; initialMessages: ClientMessage[] }) {
  const [messages, setMessages] = useState(initialMessages);
  const containerRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const lastSignature = useRef(signature(initialMessages));

  useEffect(() => {
    let cancelled = false;

    async function poll() {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch(`/api/admin/leads/${leadId}/messages`, { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as { messages: ClientMessage[] };
        const next = signature(data.messages);
        if (!cancelled && next !== lastSignature.current) {
          lastSignature.current = next;
          setMessages(data.messages);
        }
      } catch {
        // Falha de rede passageira: tenta de novo no próximo ciclo.
      }
    }

    const timer = setInterval(poll, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [leadId]);

  useEffect(() => {
    const element = containerRef.current;
    if (element && stickToBottom.current) element.scrollTop = element.scrollHeight;
  }, [messages]);

  function handleScroll() {
    const element = containerRef.current;
    if (!element) return;
    stickToBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 120;
  }

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      className="flex h-[calc(100vh-430px)] min-h-[380px] flex-col gap-3 overflow-y-auto rounded-2xl border border-slate-200/70 bg-[#eaf0fb] bg-[radial-gradient(circle_at_20%_10%,rgba(38,112,255,0.06),transparent_40%)] p-5 shadow-inner"
    >
      {messages.map((message, index) => {
        const day = formatDayLabel(message.createdAt);
        const showDay = index === 0 || formatDayLabel(messages[index - 1]!.createdAt) !== day;
        return (
          <div key={message.id} className="flex flex-col gap-3">
            {showDay && (
              <div className="my-1 flex justify-center">
                <span className="rounded-full bg-white/80 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 shadow-sm">{day}</span>
              </div>
            )}
            <MessageBubble message={message} />
          </div>
        );
      })}
      {messages.length === 0 && <p className="text-sm text-slate-400">Nenhuma mensagem ainda.</p>}
    </div>
  );
}
