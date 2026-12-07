import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";
import JsonLd from "@/components/seo/JsonLd";
import { graph, organizationLd, websiteLd } from "@/lib/seo/jsonLd";
import { SITE_INDEXABLE, SITE_URL } from "@/lib/seo/profile";
import ConsultationWidget from "@/components/landing/ConsultationWidget";

/**
 * Базовый адрес сайта берем из общего профиля (`src/lib/seo/profile.ts`) — тем же
 * значением подписаны llms.txt, identity.json и разметка Schema.org, иначе они
 * разъедутся. Next разворачивает по нему относительные ссылки на картинки: без
 * metadataBase в OG-превью уезжает localhost, и мессенджеры показывают битую
 * картинку вместо логотипа.
 */

/**
 * Превью для соцсетей и мессенджеров. Ровно 1200×630 — иначе Telegram, LinkedIn
 * и Facebook обрежут картинку или покажут крошечный квадрат вместо баннера.
 */
const OG_IMAGE = {
  url: "/images/og-cover.png",
  width: 1200,
  height: 630,
  alt: "ИИ, который усиливает профессионалов и команды",
};

const metrikaId = process.env.YANDEX_METRIKA_ID ??
  (new URL(SITE_URL).origin === "https://vibemind.by" ? "114145936" : "");

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  alternates: {
    canonical: "/",
    types: {
      // Краткий «паспорт» сайта для языковых моделей — см. src/lib/seo/llms.ts
      "text/plain": `${SITE_URL}/llms.txt`,
    },
  },
  title: "ИИ, который усиливает профессионалов и команды",
  // Держим в пределах ~160 символов: длиннее Google и Яндекс обрезают многоточием
  description:
    "ВайбМайнд обучает профессионалов работать с ИИ на реальных задачах, помогает улучшать процессы, создавать дорожную карту изменений и прикладные ИИ-решения.",
  applicationName: "ВайбМайнд",
  keywords: [
    "внедрение ИИ в организации",
    "корпоративное обучение ИИ",
    "нейросервисы для бизнеса",
    "AI-ассистент под задачу",
    "чат-бот для компании",
    "искусственный интеллект Беларусь",
    "ВайбМайнд",
    "VibeMind",
  ],
  authors: [{ name: "ВайбМайнд", url: SITE_URL }],
  creator: "ВайбМайнд",
  publisher: "ВайбМайнд",
  // Явное разрешение поисковикам: часть из них считает молчание запретом
  robots: SITE_INDEXABLE ? {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-snippet": -1,
      "max-image-preview": "large",
      "max-video-preview": -1,
    },
  } : { index: false, follow: false },
  openGraph: {
    type: "website",
    locale: "ru_RU",
    siteName: "ВайбМайнд",
    url: SITE_URL,
    title: "ИИ, который усиливает профессионалов и команды",
    description:
      "Работаем с ИИ, ориентируемся на людей: обучение на реальных задачах, дорожная карта изменений и прикладные решения.",
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: "ИИ, который усиливает профессионалов и команды",
    description:
      "Работаем с ИИ, ориентируемся на людей: обучение на реальных задачах, дорожная карта изменений и прикладные решения.",
    images: [OG_IMAGE.url],
  },
  /**
   * Коды подтверждения прав в Google Search Console и Яндекс.Вебмастере.
   * Без них нельзя отправить sitemap и следить за индексацией. Значения — из
   * окружения: в репозитории им не место, на сервере они добавляются в .env.
   */
  verification: {
    google: process.env.GOOGLE_SITE_VERIFICATION,
    yandex: process.env.YANDEX_VERIFICATION,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ru">
      <head>
        {/* Кто мы и что это за сайт — фактура для ИИ-поисковиков на каждой странице.
            Разметка конкретного контента (решения, курс, FAQ) живет в layout-ах разделов. */}
        <JsonLd data={graph(organizationLd(), websiteLd())} />
      </head>
      <body>
        {children}
        {new URL(SITE_URL).origin === "https://vibemind.pro" && <ConsultationWidget />}
        {/^[1-9]\d{0,14}$/.test(metrikaId) && <Script id="yandex-metrika" strategy="afterInteractive">{`
          (function(m,e,t,r,i,k,a){
            m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};
            m[i].l=1*new Date();
            k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a);
          })(window,document,"script","https://mc.yandex.ru/metrika/tag.js","ym");
          ym(${metrikaId}, "init", { clickmap:true, trackLinks:true, accurateTrackBounce:true, webvisor:true });
          (function(){
            function page(){ return location.pathname + location.search; }
            var previous=page();
            function track(){
              var current=page();
              if(current!==previous){ previous=current; ym(${metrikaId},"hit",location.href); }
            }
            var push=history.pushState;
            history.pushState=function(){ var result=push.apply(this,arguments); track(); return result; };
            var replace=history.replaceState;
            history.replaceState=function(){ var result=replace.apply(this,arguments); track(); return result; };
            addEventListener("popstate",track);
          })();
        `}</Script>}
      </body>
    </html>
  );
}
