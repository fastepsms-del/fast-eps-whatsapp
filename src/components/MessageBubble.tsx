"use client";

import type { ClientMessage } from "@/lib/conversation/clientMessage";

const TIME_ZONE = "America/Campo_Grande";

/** Data/hora no fuso da empresa, igual no servidor e no navegador. */
export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", { timeZone: TIME_ZONE });
}

/** Só a hora (HH:mm), como no WhatsApp. */
export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("pt-BR", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });
}

/** "Hoje", "Ontem" ou a data, para o separador de dias da conversa. */
export function formatDayLabel(iso: string): string {
  const fmt = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: TIME_ZONE });
  const day = fmt(new Date(iso));
  if (day === fmt(new Date())) return "Hoje";
  if (day === fmt(new Date(Date.now() - 86_400_000))) return "Ontem";
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: TIME_ZONE, day: "2-digit", month: "long", year: "numeric" });
}

const SENT_MEDIA_LABELS: Record<string, string> = {
  IMAGE: "📷 Foto enviada",
  AUDIO: "🎤 Áudio enviado",
  VIDEO: "🎬 Vídeo enviado",
  DOCUMENT: "📎 Arquivo enviado",
};

/** Transforma links em texto em links clicáveis (notas internas com o orçamento). */
function Linkified({ text }: { text: string }) {
  return (
    <>
      {text.split(/(https?:\/\/\S+)/g).map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noreferrer" className="break-all font-semibold text-brand-700 underline">
            {part}
          </a>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

export function MessageBubble({ message }: { message: ClientMessage }) {
  if (message.type === "SYSTEM") {
    return (
      <div className="self-center">
        <div className="max-w-[560px] rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 shadow-sm">
          <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-600">
            🔒 Nota interna · só a equipe vê
          </div>
          <div className="whitespace-pre-wrap">
            <Linkified text={message.content ?? ""} />
          </div>
          <div className="mt-1 text-[10px] text-amber-600/80">{formatTime(message.createdAt)}</div>
        </div>
      </div>
    );
  }
  const inbound = message.direction === "INBOUND";
  const mediaUrl = message.hasMedia ? `/api/admin/media/${message.id}` : null;
  const sentLabel = !message.hasMedia ? SENT_MEDIA_LABELS[message.type] : undefined;
  const text = message.content ?? (message.hasMedia || sentLabel ? "" : `[${message.type}]`);

  return (
    <div
      className={`max-w-[75%] rounded-2xl px-3.5 py-2 text-sm shadow-sm ${
        inbound
          ? "self-start rounded-bl-md border border-slate-200/70 bg-white text-slate-800"
          : "self-end rounded-br-md bg-gradient-to-br from-brand-500 to-brand-700 text-white"
      }`}
    >
      {mediaUrl && message.type === "IMAGE" && (
        <a href={mediaUrl} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={mediaUrl} alt="Foto da conversa" loading="lazy" className="mb-1 max-h-64 rounded" />
        </a>
      )}
      {mediaUrl && message.type === "AUDIO" && <audio controls preload="none" src={mediaUrl} className="mb-1 max-w-full" />}
      {mediaUrl && (message.type === "DOCUMENT" || message.type === "VIDEO") && (
        <a href={mediaUrl} target="_blank" rel="noreferrer" className="mb-1 block underline">
          {message.type === "VIDEO" ? "Abrir vídeo" : "Abrir documento"}
        </a>
      )}
      {sentLabel && <div className="mb-1 text-xs opacity-80">{sentLabel}</div>}
      {text && <div className="whitespace-pre-wrap">{text}</div>}
      <div className={`mt-1 flex items-center gap-1 text-[10px] ${inbound ? "text-slate-400" : "text-brand-100"}`}>
        <span title={formatDateTime(message.createdAt)}>{formatTime(message.createdAt)}</span>
        {message.isFollowUp && <span>· follow-up</span>}
        {!inbound && !message.isAutomated && <span>· manual</span>}
        {message.intent && <span>· {message.intent}</span>}
        {!inbound && <MessageStatusIcon status={message.status} />}
      </div>
    </div>
  );
}

function MessageStatusIcon({ status }: { status: string }) {
  if (status === "FAILED") {
    return (
      <svg viewBox="0 0 16 16" className="h-3 w-3 text-red-300" fill="none">
        <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.4" />
        <path d="M8 5v3.5M8 11h.01" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (status === "QUEUED" || status === "SENT") {
    return (
      <svg viewBox="0 0 16 16" className="h-3 w-3 text-brand-200" fill="none">
        <path d="M3 8.5 6.5 12 13 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 16" className={`h-3 w-4 ${status === "READ" ? "text-sky-200" : "text-brand-200"}`} fill="none">
      <path d="M1 8.5 4.5 12 11 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M7 8.5 10.5 12 19 2.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
