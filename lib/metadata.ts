import type { Metadata } from 'next';
import type { Locale } from '@/config/site';
import { getSiteConfig, siteConfig } from '@/config/site';
import { localeAlternates } from '@/lib/i18n';

export type MetadataLanguages = { zh: boolean; en: boolean };

export function buildMetadata(
  locale: Locale,
  path: string,
  overrides?: { title?: string; description?: string },
  languageAvailability?: MetadataLanguages,
): Metadata {
  const config = getSiteConfig(locale);
  const alt = localeAlternates(path);
  const canonical = locale === 'en' ? alt.en : alt.zh;
  const languages: Record<string, string> = {};
  // 只有对应语言真的存在时才输出 hreflang，避免指向 404
  if (languageAvailability?.zh !== false) languages['zh-CN'] = alt.zh;
  if (languageAvailability?.en !== false) languages['en'] = alt.en;
  if (languageAvailability?.zh !== false) languages['x-default'] = alt.zh;
  const title = overrides?.title ?? (locale === 'en'
    ? 'LuMaRen · Sector 07, 3088 — Works and Notes of an Indie Developer'
    : '鹿码人 · 3088 第七区 — 独立开发者的作品与手稿');
  const description = overrides?.description ?? (locale === 'en'
    ? 'In 3088, the sea swallowed Sector 07. LuMaRen left behind a sealed room, a caretaker unit P-9, and a room full of archives. Step in and read his works, notes and diary — an indie developer in Shanghai, ten years across web, games and AI agents.'
    : '3088 年，海水漫过第七区。鹿码人留下一间屋子、一台陪护机 P-9 和满屋档案。翻他的作品、手稿与日记——上海独立开发者，十年 Web / 游戏 / AI Agent。');
  const ogLocale = locale === 'en' ? 'en_US' : 'zh_CN';

  return {
    title,
    description,
    alternates: {
      canonical,
      languages,
    },
    openGraph: { type: 'website', locale: ogLocale, url: canonical, siteName: config.brand.label, title, description, images: [{ url: '/og-image.png', width: 1200, height: 630, alt: title }] },
    twitter: { card: 'summary_large_image', site: '@noconfuse', creator: '@noconfuse', title, description, images: ['/og-image.png'] },
  };
}

export const sharedMetadataFields = {
  metadataBase: new URL(siteConfig.url),
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, 'max-video-preview': -1, 'max-image-preview': 'large' as const, 'max-snippet': -1 } },
  icons: { icon: '/icon.svg', shortcut: '/favicon.ico', apple: '/apple-touch-icon.png' },
  manifest: '/site.webmanifest',
};