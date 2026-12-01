import type { Metadata } from 'next';
import { getSiteConfig } from '@/config/site';
import { buildMetadata, sharedMetadataFields } from '@/lib/metadata';
import { localeAlternates } from '@/lib/i18n';
import type { Locale } from '@/config/site';

export function buildLayoutMetadata(locale: Locale): Metadata {
  const config = getSiteConfig(locale);
  const personSchema = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: config.person.name,
    alternateName: locale === 'en' ? '鲍磊' : 'LuMaRen',
    url: locale === 'en' ? `${getSiteConfig(locale).url}/en` : getSiteConfig(locale).url,
    sameAs: config.social.filter(s => s.href).map(s => s.href),
    jobTitle: config.person.role,
    knowsAbout: locale === 'en'
      ? ['TypeScript', 'React', 'Next.js', 'Cocos Creator', 'WebGL', 'Indie development', 'Product design', 'Front-end architecture']
      : ['TypeScript', 'React', 'Next.js', 'Cocos Creator', 'WebGL', '独立开发', '产品设计', '前端架构'],
    description: config.person.intro,
  });

  const alt = localeAlternates('/');
  const websiteSchema = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    url: locale === 'en' ? alt.en : alt.zh,
    name: config.brand.label,
    description: config.person.intro,
    author: { '@type': 'Person', name: config.person.name, url: locale === 'en' ? alt.en : alt.zh },
    inLanguage: locale === 'en' ? 'en' : 'zh-CN',
  });

  return {
    ...sharedMetadataFields,
    metadataBase: new URL(getSiteConfig(locale).url),
    title: {
      default: locale === 'en'
        ? 'LuMaRen · Sector 07, 3088 — Works and Notes of an Indie Developer'
        : '鹿码人 · 3088 第七区 — 独立开发者的作品与手稿',
      template: `%s — ${config.person.name}`,
    },
    description: locale === 'en'
      ? 'In 3088, the sea swallowed Sector 07. LuMaRen left behind a sealed room, a caretaker unit P-9, and a room full of archives. Step in and read his works, notes and diary — an indie developer in Shanghai, ten years across web, games and AI agents.'
      : '3088 年，海水漫过第七区。鹿码人留下一间屋子、一台陪护机 P-9 和满屋档案。翻他的作品、手稿与日记——上海独立开发者，十年 Web / 游戏 / AI Agent。',
    keywords: locale === 'en'
      ? ['LuMaRen', 'indie developer', 'full-stack developer', 'AI Agent', 'Cocos Creator', 'React', 'Vue', 'TypeScript', 'Electron', 'Tauri', 'portfolio', 'FateMesh', 'SpaceRoam', '3088', 'Sector 07', 'sealed room', 'interactive narrative', 'P-9']
      : ['鹿码人', '鲍磊', '独立开发者', '全栈开发', 'AI Agent', '前端开发', '游戏研发', 'Cocos Creator', 'React', 'Vue', 'TypeScript', 'Electron', 'Tauri', '作品集', '个人网站', 'FateMesh', 'SpaceRoam', '3088', '第七区', '封闭房间', '互动叙事', 'P-9'],
    alternates: {
      canonical: locale === 'en' ? `${getSiteConfig(locale).url}/en` : getSiteConfig(locale).url,
      languages: { 'zh-CN': alt.zh, 'en': alt.en, 'x-default': alt.zh },
    },
    openGraph: { type: 'website', locale: locale === 'en' ? 'en_US' : 'zh_CN', url: locale === 'en' ? `${getSiteConfig(locale).url}/en` : getSiteConfig(locale).url, siteName: config.brand.label, title: locale === 'en' ? 'LuMaRen · Sector 07, 3088 — Works and Notes of an Indie Developer' : '鹿码人 · 3088 第七区 — 独立开发者的作品与手稿', description: config.person.intro, images: [{ url: '/og-image.png', width: 1200, height: 630, alt: config.brand.label }] },
    twitter: { card: 'summary_large_image', site: '@noconfuse', creator: '@noconfuse', title: locale === 'en' ? 'LuMaRen · Sector 07, 3088 — Works and Notes of an Indie Developer' : '鹿码人 · 3088 第七区 — 独立开发者的作品与手稿', description: config.person.intro, images: ['/og-image.png'] },
    other: { 'script:ld+json': [personSchema, websiteSchema] },
  };
}