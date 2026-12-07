import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const routerUrl = new URL("../src/lib/openrouter.ts", import.meta.url);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "./knowledge" && context.parentURL === routerUrl.href) {
      return next("./knowledge.ts", context);
    }
    return next(specifier, context);
  },
});
const { chatCompletion, chatConsultation, chatJson, transcribeAudio } = await import(routerUrl.href);
hooks.deregister();

const TEXT_PRIMARY = "openrouter/free";
const TEXT_BACKUP = "recursive/flint-v1.1:free";
const VOICE_MODEL = "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free";
const userMessages = [{ role: "user", content: "Проверка бесплатной модели" }];
const audio = new Blob(["fixture"], { type: "audio/wav" });
const result = (content, cost = 0) => Response.json({ choices: [{ message: { content } }], usage: { cost } });

function capture(t, replies) {
  const previous = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = "mock-key-for-local-test";
  t.after(() => {
    if (previous === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = previous;
  });
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(new URL(url).origin, "https://openrouter.ai");
    assert.equal(init.redirect, "error");
    assert.equal(new URL(url).pathname, "/api/v1/chat/completions");
    const body = JSON.parse(init.body);
    calls.push({ body });
    assert.ok([TEXT_PRIMARY, TEXT_BACKUP, VOICE_MODEL].includes(body.model));
    assert.equal(init.headers.Authorization, "Bearer mock-key-for-local-test");
    assert.equal(body.models, undefined);
    assert.deepEqual(body.provider.max_price, { prompt: 0, completion: 0, request: 0 });
    assert.equal(body.provider.allow_fallbacks, false);
    assert.equal(body.provider.require_parameters, true);
    assert.equal(body.provider.data_collection, "deny");
    assert.ok(replies.length, "Unexpected additional request");
    return replies.shift();
  });
  return calls;
}

test("text falls back only to a named free model, with the zero price cap", async (t) => {
  const calls = capture(t, [new Response(null, { status: 429 }), result("Ответ")]);
  assert.equal(await chatCompletion(userMessages, { system: "Test" }), "Ответ");
  assert.deepEqual(calls.map((call) => call.body.model), [TEXT_PRIMARY, TEXT_BACKUP]);
});

test("the public consultation tries Flint first and sends only bounded free requests", async (t) => {
  const calls = capture(t, [new Response(null, { status: 429 }), result("Ответ")]);
  assert.equal(await chatConsultation(userMessages, "Только факты о курсе"), "Ответ");
  assert.deepEqual(calls.map(({ body }) => body.model), [TEXT_BACKUP, TEXT_PRIMARY]);
  for (const { body } of calls) {
    assert.deepEqual(body.reasoning, { effort: "low" });
    assert.equal(body.max_tokens, 650);
    assert.deepEqual(body.messages[0], { role: "system", content: "Только факты о курсе" });
  }
});

test("text fails safely if neither free route is available", async (t) => {
  const calls = capture(t, [new Response(null, { status: 404 }), new Response(null, { status: 503 })]);
  await assert.rejects(chatCompletion(userMessages, { system: "Test" }), /Бесплатные текстовые модели/);
  assert.equal(calls.length, 2);
});

test("authentication failures never expose the upstream body or attempt a backup", async (t) => {
  const calls = capture(t, [new Response("mock-key-for-local-test", { status: 401 })]);
  await assert.rejects(chatCompletion(userMessages, { system: "Test" }), { message: "OpenRouter: HTTP 401" });
  assert.equal(calls.length, 1);
});

test("a nonzero reported cost stops processing immediately", async (t) => {
  const calls = capture(t, [result("Здесь ответ не должен вернуться", 0.1)]);
  await assert.rejects(chatCompletion(userMessages, { system: "Test" }), /ненулевую стоимость/);
  assert.equal(calls.length, 1);
});

test("a JSON validation failure tries the backup with the same JSON contract", async (t) => {
  const calls = capture(t, [result('{"wrong":true}'), result('{"answer":"Готово"}')]);
  const reply = await chatJson(userMessages, (value) => {
    assert.equal(typeof value.answer, "string");
    return value.answer;
  }, { system: "Test" });
  assert.equal(reply, "Готово");
  assert.deepEqual(calls.map((call) => call.body.model), [TEXT_PRIMARY, TEXT_BACKUP]);
  assert.ok(calls.every((call) => call.body.response_format.type === "json_object"));
});

test("voice uses the free chat audio model with the zero price cap", async (t) => {
  const calls = capture(t, [result("Проверяем голос")]);
  assert.equal(await transcribeAudio(audio, "sample.wav"), "Проверяем голос");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.model, VOICE_MODEL);
  const audioInput = calls[0].body.messages[0].content[1];
  assert.equal(audioInput.type, "input_audio");
  assert.equal(audioInput.input_audio.format, "wav");
});

test("an unsupported voice format sends no upstream request", async (t) => {
  const calls = capture(t, []);
  await assert.rejects(transcribeAudio(new Blob(["fixture"], { type: "audio/ogg" }), "sample.ogg"), /WAV или MP3/);
  assert.equal(calls.length, 0);
});

test("an unavailable voice model does not try a different endpoint", async (t) => {
  const calls = capture(t, [new Response(null, { status: 503 })]);
  await assert.rejects(transcribeAudio(audio, "sample.wav"), /HTTP 503/);
  assert.equal(calls.length, 1);
});
