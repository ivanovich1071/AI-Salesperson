"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";

export const CONSULTATION_DIALOG_ID = "vibemind-consultation";
const TITLE = "VibeMind Консультант";
const AVATAR = "/images/vibemind-consultant.webp";
const CHAT_API = "/api/consultation/chat";
const PAGES = new Set(["/", "/course", "/solutions", "/faq"]);

type Message = { role: "user" | "assistant"; content: string };

export default function ConsultationWidget() {
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const conversation = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!PAGES.has(pathname)) return;
    const request = new AbortController();
    fetch(CHAT_API, {
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(6000)]),
    })
      .then(async (response) => response.ok && (await response.json()).available === true)
      .then((ready) => { if (!request.signal.aborted) setAvailable(ready); })
      .catch(() => { if (!request.signal.aborted) setAvailable(false); });
    return () => request.abort();
  }, [pathname]);

  useEffect(() => {
    const list = conversation.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, sending]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();
    if (!available || !content || sending) return;
    const next = [...messages, { role: "user" as const, content }];
    setMessages(next);
    setDraft("");
    setError(false);
    setSending(true);

    try {
      const response = await fetch(CHAT_API, {
        method: "POST",
        credentials: "omit",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next.slice(-8) }),
        signal: AbortSignal.timeout(70_000),
      });
      if (!response.ok) throw new Error("Consultation request failed");
      const data: { reply?: unknown } = await response.json();
      if (typeof data.reply !== "string" || !data.reply.trim()) throw new Error("Missing consultation reply");
      setMessages([...next, { role: "assistant" as const, content: data.reply }].slice(-24));
    } catch {
      setMessages(messages);
      setDraft((current) => current || content);
      setError(true);
    } finally {
      setSending(false);
    }
  }

  if (!PAGES.has(pathname)) return null;

  return (
    <>
      <button
        type="button"
        aria-label={TITLE}
        title={TITLE}
        aria-haspopup="dialog"
        aria-controls={CONSULTATION_DIALOG_ID}
        onClick={() => dialog.current?.showModal()}
        className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-30 grid h-[4.25rem] w-[4.25rem] place-items-center overflow-hidden rounded-full border border-white/[.65] bg-[#d8f6f1]/[.55] shadow-[0_6px_20px_rgba(12,65,66,0.22)] backdrop-blur-md transition hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#08747a] motion-reduce:transition-none sm:bottom-6 sm:right-6 sm:h-20 sm:w-20"
      >
        {/* The pre-sized transparent WebP needs no runtime optimizer. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={AVATAR} alt="" width={256} height={256} className="h-[88%] w-[88%] object-contain" />
      </button>

      <dialog
        ref={dialog}
        id={CONSULTATION_DIALOG_ID}
        aria-labelledby={`${CONSULTATION_DIALOG_ID}-title`}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
        className="fixed inset-x-0 bottom-0 top-auto m-0 max-h-[85dvh] w-full max-w-none overflow-hidden rounded-t-[1.5rem] border-0 bg-white p-0 text-[#17383a] shadow-2xl backdrop:bg-[#112a2c]/40 sm:bottom-6 sm:left-auto sm:right-6 sm:w-[25rem] sm:rounded-[1.5rem]"
      >
        <section className="flex max-h-[85dvh] min-w-0 flex-col">
          <div className="flex shrink-0 items-center gap-3 border-b border-[#e1eeec] bg-[#edfaf8] px-4 py-3.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={AVATAR} alt="" width={256} height={256} className="h-12 w-12 rounded-full bg-[#b9f1e9] object-contain p-1" />
            <h2 id={`${CONSULTATION_DIALOG_ID}-title`} className="flex-1 text-[1rem] font-bold leading-tight">{TITLE}</h2>
            <button
              type="button"
              aria-label="Закрыть консультацию"
              onClick={() => dialog.current?.close()}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-2xl leading-none hover:bg-[#d9f1ed] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#08747a]"
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>

          {available ? (
            <>
              <div ref={conversation} role="log" aria-label="Переписка" className="min-h-28 flex-1 space-y-3 overflow-y-auto p-4 text-sm">
                <p className="rounded-2xl bg-[#edf6f5] p-3">Здравствуйте! Задайте вопрос об обучении команды или внедрении ИИ.</p>
                {messages.map((message, index) => (
                  <p key={index} className={`max-w-[95%] whitespace-pre-wrap break-words rounded-2xl p-3 ${message.role === "user" ? "ml-auto bg-[#c9f3ed]" : "bg-[#edf6f5]"}`}>
                    {message.content}
                  </p>
                ))}
              </div>
              <form onSubmit={send} className="shrink-0 border-t border-[#e1eeec] p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                {sending && <p role="status" className="mb-2 text-sm">Консультант готовит ответ…</p>}
                {error && <p role="status" className="mb-2 text-sm">Консультант временно недоступен. Попробуйте позже или свяжитесь с командой.</p>}
                <div className="flex items-end gap-2">
                  <textarea rows={2} maxLength={1500} aria-label="Ваш вопрос" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Ваш вопрос" className="min-w-0 flex-1 resize-none rounded-xl border border-[#bfd9d7] px-3 py-2 text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#08747a]" />
                  <button type="submit" disabled={sending || !draft.trim()} className="rounded-xl bg-[#08747a] px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Отправить</button>
                </div>
                <Link onClick={() => dialog.current?.close()} href="/#contacts" className="mt-3 inline-block text-sm font-medium text-[#08747a] underline">Связаться с командой</Link>
              </form>
            </>
          ) : (
            <div className="overflow-y-auto px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              <p className="mb-4 text-sm leading-relaxed" role="status">
                {available === null ? "Подключаем консультанта…" : "ИИ‑консультация временно недоступна. По вопросам обучения и внедрения ИИ можно обратиться к команде ВайбМайнд."}
              </p>
              <Link href="/#contacts" onClick={() => dialog.current?.close()} className="inline-flex rounded-xl bg-[#08747a] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#075c60] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#08747a]">
                Связаться с командой
              </Link>
            </div>
          )}
        </section>
      </dialog>
    </>
  );
}
