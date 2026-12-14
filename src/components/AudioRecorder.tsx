"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MAX_MEDIA_BYTES } from "@/lib/conversation/mediaLimits";

type State = "idle" | "recording" | "ready" | "sending";

/** Grava áudio pelo microfone do navegador e envia como mensagem de voz no WhatsApp do cliente. */
export function AudioRecorder({ leadId }: { leadId: string }) {
  const router = useRouter();
  const [state, setState] = useState<State>("idle");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const blob = useRef<Blob | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
    recorder.current?.stream.getTracks().forEach((t) => t.stop());
  }, []);

  async function start() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((m) => MediaRecorder.isTypeSupported(m));
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunks.current = [];
      rec.ondataavailable = (e) => e.data.size > 0 && chunks.current.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const result = new Blob(chunks.current, { type: rec.mimeType || "audio/webm" });
        blob.current = result;
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setPreviewUrl(URL.createObjectURL(result));
        setState("ready");
        if (result.size > MAX_MEDIA_BYTES) setError("Áudio grande demais (máximo 4 MB). Grave um mais curto.");
      };
      recorder.current = rec;
      rec.start();
      setSeconds(0);
      timer.current = setInterval(() => setSeconds((s) => s + 1), 1000);
      setState("recording");
    } catch {
      setError("Não consegui acessar o microfone. Libere a permissão no navegador.");
    }
  }

  function stop() {
    if (timer.current) clearInterval(timer.current);
    recorder.current?.stop();
  }

  function discard() {
    blob.current = null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setError(null);
    setState("idle");
  }

  async function send() {
    if (!blob.current || blob.current.size > MAX_MEDIA_BYTES) return;
    setState("sending");
    setError(null);
    const ext = blob.current.type.includes("ogg") ? "ogg" : blob.current.type.includes("mp4") ? "m4a" : "webm";
    const form = new FormData();
    form.append("file", new File([blob.current], `audio.${ext}`, { type: blob.current.type }));
    try {
      const response = await fetch(`/api/admin/leads/${leadId}/send-media`, { method: "POST", body: form, headers: { accept: "application/json" } });
      if (!response.ok) throw new Error(String(response.status));
      discard();
      router.refresh();
    } catch {
      setError("Não foi possível enviar o áudio. Tente de novo.");
      setState("ready");
    }
  }

  const mmss = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {state === "idle" && (
        <button type="button" onClick={start} className="btn-ghost">
          🎤 Gravar áudio
        </button>
      )}
      {state === "recording" && (
        <>
          <span className="flex items-center gap-2 rounded-full bg-red-50 px-3 py-1.5 text-sm font-medium text-red-600">
            <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" /> Gravando {mmss}
          </span>
          <button type="button" onClick={stop} className="btn-primary">
            Parar
          </button>
        </>
      )}
      {(state === "ready" || state === "sending") && previewUrl && (
        <>
          <audio controls src={previewUrl} className="h-9 max-w-[240px]" />
          <button type="button" onClick={send} disabled={state === "sending" || Boolean(error)} className="btn-primary disabled:opacity-50">
            {state === "sending" ? "Enviando…" : "Enviar áudio"}
          </button>
          <button type="button" onClick={discard} disabled={state === "sending"} className="btn-ghost">
            Descartar
          </button>
        </>
      )}
      {error && <span className="w-full text-xs text-red-600">{error}</span>}
    </div>
  );
}
