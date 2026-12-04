import { test, expect } from "@playwright/test";

/** Главная страница ВайбМайнд: навигация, витрина решений, адаптив. */

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("грузится без ошибок в консоли", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.reload();
  await expect(page).toHaveTitle("ИИ, который усиливает профессионалов и команды");
  expect(errors).toEqual([]);
});

test("логотип и брендинг", async ({ page }) => {
  // Прозрачный знак, а не старый jpg с белым фоном
  const logos = page.locator('header img, nav img');
  await expect(logos.first()).toHaveAttribute("src", /vibemind-logo-light\.png|vibemind-icon\.png/);
  // «Лаб» из названия убрано по правке заказчика
  await expect(page.locator("body")).not.toContainText("ВайбМайнд Лаб");
});

test("якорная навигация ведёт к секциям", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "на мобильном меню в бургере — проверяется отдельным тестом");
  for (const [label, id] of [
    ["Как мы работаем", "process"],
    ["Обучение", "training"],
    ["О компании", "about"],
  ] as const) {
    await page.locator("nav").getByRole("link", { name: label, exact: true }).click();
    await expect(page.locator(`#${id}`)).toBeInViewport({ timeout: 5000 });
  }
});

test("CTA ведут на курс и в визард", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "на мобильном CTA в бургер-меню");
  await page.locator("nav").getByRole("link", { name: "ИИ-консультация" }).click();
  await expect(page).toHaveURL(/\/app/);
  await page.goBack();

  await page.getByRole("link", { name: "Посмотреть программы обучения", exact: true }).click();
  await expect(page).toHaveURL(/\/course/);
});

test.describe("Ролик о компании", () => {
  test("до прокрутки видео не грузится — только постер", async ({ page }) => {
    const video = page.locator("#video video");
    await expect(video).toHaveAttribute("preload", "none");
    await expect(video).toHaveAttribute("poster", "/images/video-poster.jpg");
    // readyState 0 = ни байта видео ещё не запрошено
    expect(await video.evaluate((v: HTMLVideoElement) => v.readyState)).toBe(0);
  });

  test("на десктопе стартует сам и без звука, на мобильном ждёт тапа", async ({
    page,
  }, testInfo) => {
    const video = page.locator("#video video");
    await page.locator("#video").scrollIntoViewIfNeeded();

    if (testInfo.project.name === "mobile") {
      // Мобильный трафик не тратим без спроса
      await page.waitForTimeout(1500);
      expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
      return;
    }

    await expect
      .poll(async () => video.evaluate((v: HTMLVideoElement) => v.paused), { timeout: 8000 })
      .toBe(false);
    expect(await video.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);

    // Уехали со секции — ролик встал, чтобы не крутиться вхолостую
    await page.locator("#contacts").scrollIntoViewIfNeeded();
    await expect
      .poll(async () => video.evaluate((v: HTMLVideoElement) => v.paused), { timeout: 5000 })
      .toBe(true);
  });
});

test.describe("Лаборатория решений (тизер на главной)", () => {
  test("показывает 3 карточки и ведёт на всю витрину", async ({ page }) => {
    await expect(page.locator("#solutions button")).toHaveCount(3);
    await page.locator("#solutions").getByRole("link", { name: /Перейти в Лабораторию/ }).click();
    await expect(page).toHaveURL(/\/solutions$/);
    // «Не меньше»: admin-solutions.spec.ts параллельно добавляет свои карточки
    await expect(page.locator("#solutions button").nth(7)).toBeVisible();
  });

  test("пункт меню «Лаборатория решений» ведёт к тизеру на главной", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "mobile", "на мобильном меню в бургере");
    await page.locator("nav").getByRole("link", { name: "Лаборатория решений", exact: true }).click();
    await expect(page).toHaveURL(/\/#solutions$/);
    await expect(page.locator("#solutions")).toBeInViewport();
  });

  test("карточка открывает модалку и закрывается", async ({ page }) => {
    // Модалка — оверлей на всю страницу; имя решения есть и в карточке, поэтому ищем внутри неё
    const modal = page.locator("div.fixed.inset-0.z-50");

    await page.locator("#solutions button").first().click();
    await expect(modal).toBeVisible();
    await expect(modal.getByRole("heading", { name: "Корпоративный календарь" })).toBeVisible();
    await expect(modal.getByText("Что умеет")).toBeVisible();
    await expect(modal.getByText("Стоимость: от 900 BYN единоразово")).toBeVisible();
    await expect(modal.getByText("Без обязательной ежемесячной платы", { exact: false })).toBeVisible();

    // Крестик
    await modal.getByRole("button", { name: "Закрыть" }).click();
    await expect(modal).toBeHidden();

    // Клик по фону (в угол оверлея, мимо белой карточки)
    await page.locator("#solutions button").first().click();
    await expect(modal).toBeVisible();
    await modal.click({ position: { x: 5, y: 5 } });
    await expect(modal).toBeHidden();
  });

  test("ссылка первой карточки открывает демо календаря", async ({ page }) => {
    const modal = page.locator("div.fixed.inset-0.z-50");
    await page.locator("#solutions button").first().click();
    const live = modal.getByRole("link", { name: "Открыть демо" });
    await expect(live).toHaveAttribute(
      "href",
      "https://vibemind.by/calendar/demo.html?demo=1"
    );
    await expect(live).toHaveAttribute("target", "_blank");
  });

  test("публичное демо календаря размещено на сайте", async ({ request }) => {
    const response = await request.get("/calendar/demo.html?demo=1");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/html");
    expect(await response.text()).toContain("get_demo_workspace");
  });
});

test("контакты: телефон и телеграм компании", async ({ page }) => {
  await expect(page.getByRole("link", { name: /\+375 29 7-200-700/ })).toHaveAttribute(
    "href",
    "tel:+375297200700"
  );
  await expect(page.getByRole("link", { name: "@vibemindpro" })).toHaveAttribute(
    "href",
    "https://t.me/vibemindpro"
  );
});

test("FAQ заметен в меню и на главной, Instagram доступен в футере", async ({ page }, testInfo) => {
  const menu = page.getByRole("button", { name: "Меню" });
  if (testInfo.project.name === "mobile") await menu.click();
  await expect(page.locator("nav").getByRole("link", { name: "Вопросы и ответы" })).toHaveAttribute(
    "href",
    "/faq"
  );
  if (testInfo.project.name === "mobile") await menu.click();
  await expect(page.getByRole("link", { name: "Открыть вопросы и ответы" })).toHaveAttribute(
    "href",
    "/faq"
  );
  await expect(page.locator("footer").getByRole("link", { name: "Instagram" })).toHaveAttribute(
    "href",
    "https://www.instagram.com/vibemind_by/"
  );
});

test("фотолента объединяет человекоцентричный тезис и доверие", async ({ page }) => {
  const band = page.locator(".vm-proof-band");
  await expect(band).toBeVisible();
  await expect(band.getByRole("heading", { name: /ИИ – в руках профессионала/ })).toBeVisible();
  await expect(band.getByRole("heading", { name: "Нам доверяют" })).toBeVisible();
  await expect(band.locator(".vm-proof-gallery img")).toHaveCount(3);
  await expect(band.getByText("АО ЭЛТИ-КУДИЦ", { exact: true })).toHaveCSS("white-space", "nowrap");
  const trustPanel = await band.locator(".vm-proof-glass").boundingBox();
  const companies = await band.locator("[data-trusted-company]").all();
  for (const company of companies) {
    const box = await company.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(trustPanel!.x - 1);
    expect(box!.x + box!.width).toBeLessThanOrEqual(trustPanel!.x + trustPanel!.width + 1);
  }
  await expect(page.getByText("ИИ не вместо профессионала", { exact: true })).toHaveCount(0);
});

test("переход к Лаборатории компактный и без повторяющей строки", async ({ page }) => {
  const bridge = page.locator(".vm-lab-bridge");
  await expect(bridge.getByRole("heading", { name: "Не каждой задаче нужен собственный ИИ" })).toBeVisible();
  await expect(bridge).toContainText("наиболее подходящее решение");
  await expect(page.getByText(/собираем в Лаборатории решений/)).toHaveCount(0);
});

test.describe("блок «Как мы работаем»", () => {
  test("пять последовательных шагов метода ВайбМайнд", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "mobile", "на мобильном карточки в столбик");

    const cards = page.locator("#process .vm-process-card");
    await expect(cards).toHaveCount(5);

    // Стрелки-цепочка 1→2→3→4 убраны: это точки входа, а не этапы
    const arrows = page.locator("#process div[aria-hidden]").filter({ hasText: "→" });
    await expect(arrows).toHaveCount(0);

    await expect(page.locator("#process")).toContainText("От людей и рабочих задач");
    await expect(page.locator("#process")).toContainText("Диагностируем");
    await expect(page.locator("#process")).toContainText("Оставляем компетенции внутри команды");
  });

  test("карточки одной высоты", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "mobile", "на мобильном карточки в столбик, высоты разные");
    const boxes = await page.locator("#process .vm-process-card").all();
    const heights = await Promise.all(
      boxes.map(async (b) => Math.round((await b.boundingBox())!.height))
    );
    expect(new Set(heights).size).toBe(1);
  });
});

test("нет горизонтального скролла", async ({ page }) => {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1
  );
  expect(overflow).toBe(false);
});

test("навбар не ломается на узком десктопе (~950px)", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "проверка для десктопа");
  await page.setViewportSize({ width: 950, height: 800 });

  // Регрессия: «ВайбМайндПреимущества» наезжали друг на друга
  await expect(page.getByRole("button", { name: "Меню" })).toBeVisible();
  const desktopMenu = page.locator("nav ul").first();
  await expect(desktopMenu).toBeHidden();
});

test("мобильное бургер-меню открывается и ведёт по ссылке", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "desktop", "проверка для мобильного");

  const burger = page.getByRole("button", { name: "Меню" });
  await expect(burger).toBeVisible();
  await burger.click();
  const menuLink = page.locator("nav ul").getByRole("link", { name: "О компании" });
  await expect(menuLink).toBeVisible();
  await menuLink.click();
  await expect(page.locator("#about")).toBeInViewport();
});
