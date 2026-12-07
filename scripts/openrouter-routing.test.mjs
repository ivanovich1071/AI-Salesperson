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
const { chatCompletion, chatJson, transcribeAudio } = await import(routerUrl.href);
hooks.deregister();

const TEXT_PRIMARY = "google/gemma-4-31b-it:free";
const TEXT_BACKUP = "recursive/flint-v1.1:free";
const TRANSCRIPTION = "fish-audio/transcribe-2-pro:free";
const VOICE_BACKUP = "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free";
const userMessages = [{ role: "user", content: "Проверка бесплатной модели" }];
const audio = new Blob(["fixture"], { type: "audio/wav" });
const result = (content, cost = 0) => Response.json({ choices: [{ message: { content } }], usage: { cost } });
const freeModel = (pricing = { prompt: "0", completion: "0" }) =>
  Response.json({ data: [{ id: TRANSCRIPTION, pricing }] });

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
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ path: new URL(url).pathname, body });
    if (body) {
      assert.match(body.model, /:free$/);
      assert.equal(init.headers.Authorization, "Bearer mock-key-for-local-test");
      assert.equal(body.models, undefined);
    } else {
      assert.equal(init.headers?.Authorization, undefined);
    }
    assert.ok(replies.length, "Unexpected additional request");
    return replies.shift();
  });
  return calls;
}

test("text falls back only to a named free model, with the zero price cap", async (t) => {
  const calls = capture(t, [new Response(null, { status: 429 }), result("Ответ")]);
  assert.equal(await chatCompletion(userMessages, { system: "Test" }), "Ответ");
  assert.deepEqual(calls.map((call) => call.body.model), [TEXT_PRIMARY, TEXT_BACKUP]);
  for (const { body } of calls) {
    assert.deepEqual(body.provider.max_price, { prompt: 0, completion: 0, request: 0 });
    assert.equal(body.provider.allow_fallbacks, false);
    assert.equal(body.provider.require_parameters, true);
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

test("voice uses the dedicated endpoint only after checking its exact zero price", async (t) => {
  const calls = capture(t, [freeModel(), Response.json({ text: "Проверяем голос", usage: { cost: 0 } })]);
  assert.equal(await transcribeAudio(audio, "sample.wav"), "Проверяем голос");
  assert.equal(calls[0].path, "/api/v1/models");
  assert.equal(calls[1].path, "/api/v1/audio/transcriptions");
  assert.equal(calls[1].body.model, TRANSCRIPTION);
  assert.equal(calls[1].body.input_audio.format, "wav");
});

test("a changed transcription price skips the native endpoint", async (t) => {
  const calls = capture(t, [freeModel({ prompt: "0", completion: "0", request: "0.01" }), result("Резерв")]);
  assert.equal(await transcribeAudio(audio, "sample.wav"), "Резерв");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].path, "/api/v1/chat/completions");
  assert.equal(calls[1].body.model, VOICE_BACKUP);
  assert.equal(calls[1].body.messages[0].content[1].type, "input_audio");
  assert.deepEqual(calls[1].body.provider.max_price, { prompt: 0, completion: 0, request: 0 });
});

test("an unavailable voice service tries only the free audio-capable backup", async (t) => {
  const calls = capture(t, [freeModel(), new Response(null, { status: 503 }), result("Резерв")]);
  assert.equal(await transcribeAudio(audio, "sample.wav"), "Резерв");
  assert.deepEqual(calls.slice(1).map((call) => call.body.model), [TRANSCRIPTION, VOICE_BACKUP]);
});
