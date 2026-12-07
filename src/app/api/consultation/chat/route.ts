import { NextResponse } from "next/server";
import { z } from "zod";
import { chatConsultation } from "@/lib/openrouter";
import { COURSE } from "@/lib/seo/profile";

export const runtime = "nodejs";

const payload = z.object({
  messages: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().trim().min(1).max(1500),
  })).min(1).max(8),
});

const consultationFacts = [
  COURSE.description,
  `${COURSE.mode}. Продолжительность одного модуля — ${COURSE.moduleHours} часа.`,
  "Для начинающих есть базовое знакомство с ИИ, промптами и файлами. Среди прикладных тем есть документы, таблицы, анализ данных, маркетинг и управление.",
  "Команда также консультирует по внедрению ИИ и разрабатывает ИИ-ассистентов и автоматизации для рабочих процессов.",
  "Состав программы, итоговую стоимость и сроки команда согласует с заказчиком.",
].join("\n");

const system = [
  "Ты текстовый консультант на сайте компании «ВайбМайнд». Отвечай кратко по-русски, только о её программах и услугах. Используй приведённые факты и историю диалога.",
  "Если сведений не хватает, предложи нажать «Связаться с командой». Не придумывай цену и сроки, не подтверждай бронь и не запрашивай контакты или личные данные.",
  consultationFacts,
].join("\n");

const noCache = { "Cache-Control": "no-store" };

export function GET() {
  return NextResponse.json({ available: Boolean(process.env.OPENROUTER_API_KEY) }, { headers: noCache });
}

export async function POST(req: Request) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type") ?? "")) {
    return NextResponse.json({ error: "Ожидается JSON." }, { status: 415, headers: noCache });
  }

  const parsed = payload.safeParse(await req.json().catch(() => undefined));
  if (!parsed.success || parsed.data.messages.at(-1)?.role !== "user") {
    return NextResponse.json({ error: "Введите вопрос для консультации." }, { status: 400, headers: noCache });
  }

  try {
    const reply = (await chatConsultation(parsed.data.messages, system)).trim().slice(0, 1500);
    return NextResponse.json({ reply }, { headers: noCache });
  } catch (error) {
    // Transport errors from the OpenRouter client contain statuses, not request payloads.
    console.error("[consultation/chat]", error instanceof Error ? error.message : "Request failed");
    return NextResponse.json(
      { error: "Консультант временно недоступен. Попробуйте позже или свяжитесь с командой." },
      { status: 503, headers: noCache },
    );
  }
}
