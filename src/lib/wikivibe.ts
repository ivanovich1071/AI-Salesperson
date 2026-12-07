const CHAT_ENDPOINT = "https://api.wikivibe.dev/v1/chat/completions";

type Message = { role: "user" | "assistant"; content: string };

function settings() {
  const key = process.env.WIKIVIBE_API_KEY?.trim();
  const model = process.env.WIKIVIBE_CHAT_MODEL?.trim();
  return key && model ? { key, model } : null;
}

export function wikiVibeConfigured(): boolean {
  return settings() !== null;
}

export async function chatWithWikiVibe(messages: Message[], system: string): Promise<string> {
  const config = settings();
  if (!config) throw new Error("WikiVibe chat is not configured");

  let response: Response;
  try {
    response = await fetch(CHAT_ENDPOINT, {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
      headers: { Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.model,
        messages: [{ role: "system", content: system }, ...messages],
        max_tokens: 650,
        stream: false,
      }),
    });
  } catch (error) {
    throw new Error(error instanceof Error && error.name === "TimeoutError"
      ? "WikiVibe request timed out"
      : "WikiVibe request failed");
  }

  if (!response.ok) throw new Error(`WikiVibe: HTTP ${response.status}`);
  const result: { choices?: { message?: { content?: unknown } }[] } | null =
    await response.json().catch(() => null);
  const text = result?.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) throw new Error("WikiVibe returned no text");
  return text.trim();
}
