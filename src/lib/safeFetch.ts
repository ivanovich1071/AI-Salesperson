import dns from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { Agent, fetch, type Response } from "undici";

/**
 * Защита от SSRF для роутов, которые ходят по адресу, присланному пользователем.
 *
 * Проблема: форма «Сайт компании» заставляет НАШ сервер сделать запрос. Без проверок
 * туда можно подставить `http://127.0.0.1:3100/api/...`, внутреннюю сеть хостера или
 * служебный адрес облака `169.254.169.254` — и получить ответ обратно в браузер.
 *
 * Работает только в Node-рантайме: нужен резолвер DNS.
 */

const MAX_REDIRECTS = 3;
const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 10_000;

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36";

const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const reservedV6 = new BlockList();
reservedV6.addSubnet("2001::", 23, "ipv6");
reservedV6.addSubnet("2001:db8::", 32, "ipv6");
reservedV6.addSubnet("2002::", 16, "ipv6");
reservedV6.addSubnet("3fff::", 20, "ipv6");

function isPrivateV4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true; // не разобрали адрес — считаем опасным
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local: метаданные облачных провайдеров
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && parts[2] === 100) return true;
  if (a === 203 && b === 0 && parts[2] === 113) return true;
  if (a >= 224) return true; // multicast и зарезервированные
  return false;
}

function isPrivateV6(ip: string): boolean {
  return !globalV6.check(ip, "ipv6") || reservedV6.check(ip, "ipv6");
}

/**
 * Проверяет, что адрес внешний и публичный.
 * Бросает исключение, если схема не та или хост резолвится в приватную сеть.
 *
 * Возвращает проверенные адреса для соединения. DNS повторно не используется.
 */
async function resolvePublicUrl(raw: string) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Некорректный адрес");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Разрешены только http и https");
  }

  const host = url.hostname.replace(/^\[|\]$/g, "");

  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) {
    throw new Error("Внутренние адреса запрещены");
  }

  const family = isIP(host);
  const records = family ? [{ address: host, family }] : await dns.lookup(host, { all: true });
  if (records.length === 0) throw new Error("Хост не резолвится");

  for (const { address, family } of records) {
    const bad = family === 6 ? isPrivateV6(address) : isPrivateV4(address);
    if (bad) throw new Error("Внутренние адреса запрещены");
  }

  return { url, records };
}

/**
 * Скачивает страницу с проверкой каждого редиректа и жестким лимитом размера.
 * Редирект проверяется отдельно — иначе публичный адрес уводит во внутреннюю сеть
 * ответом 302, минуя первую проверку.
 */
export async function safeFetchHtml(raw: string): Promise<string> {
  let current = raw;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const { url, records } = await resolvePublicUrl(current);
    const agent = new Agent({
      connect: {
        lookup(_hostname, options, callback) {
          if (options.all) {
            callback(null, records);
          } else {
            const { address, family } = records[0];
            callback(null, address, family);
          }
        },
      },
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      const res = await fetch(url, {
        dispatcher: agent,
        signal: controller.signal,
        redirect: "manual",
        headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml" },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (!location) throw new Error("Редирект без адреса");
        current = new URL(location, url).toString();
        continue;
      }

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const declared = Number(res.headers.get("content-length") ?? 0);
      if (declared > MAX_BYTES) throw new Error("Страница слишком большая");

      return await readCapped(res);
    } finally {
      clearTimeout(timer);
      await agent.destroy();
    }
  }

  throw new Error("Слишком много редиректов");
}

/** Читает тело потоком и обрывает на лимите, чтобы гигабайтный файл не съел память. */
async function readCapped(res: Response): Promise<string> {
  if (!res.body) return "";

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  const chunks: string[] = [];
  let received = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > MAX_BYTES) {
        await reader.cancel();
        break;
      }
      chunks.push(decoder.decode(value, { stream: true }));
    }
  } finally {
    reader.releaseLock();
  }

  chunks.push(decoder.decode());
  return chunks.join("");
}
