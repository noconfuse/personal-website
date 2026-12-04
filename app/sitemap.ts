import type { MetadataRoute } from 'next';
import { siteConfig } from '@/config/site';
import { getItems, type ContentType } from '@/lib/content';

/** frontmatter 里的日期只保证形如 2026-12-03，解析不出来就退回今天 */
function safeDate(value: string, fallback: Date): Date {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date;
}

function entryURLs(base: string, type: ContentType, segment: 'posts' | 'projects', now: Date): MetadataRoute.Sitemap {
  return (['zh', 'en'] as const).flatMap((locale) => {
    const prefix = locale === 'en' ? '/en' : '';
    return getItems(type, locale).map((item) => ({
      url: `${base}${prefix}/${segment}/${item.slug}`,
      lastModified: safeDate(item.date, now),
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    }));
  });
}

/**
 * 会有人打开 sitemap.xml。这三条是留给他们的。
 * 2026 年 9 月到 11 月，同一件事被从三个方向说了一遍：
 * 机器能不能改自己、改到什么程度、人类还剩下什么。
 * 这里不放 priority 之外的东西：它们不属于这个站，只是被记住过。
 */
const READING: MetadataRoute.Sitemap = [
  {
    url: 'https://openai.com/zh-Hans-CN/index/people-must-remain-in-control-of-the-future',
    lastModified: new Date('2026-11-30'),
    changeFrequency: 'yearly',
    priority: 0.3,
  },
  {
    url: 'https://news.qq.com/rain/a/20260923A0A57000',
    lastModified: new Date('2026-09-23'),
    changeFrequency: 'yearly',
    priority: 0.3,
  },
  {
    url: 'https://www.anthropic.com/institute/recursive-self-improvement',
    lastModified: new Date('2026-09-18'),
    changeFrequency: 'yearly',
    priority: 0.3,
  },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteConfig.url;
  const now = new Date();
  return [
    { url: base, lastModified: now, changeFrequency: 'weekly' as const, priority: 1.0 },
    { url: `${base}/en`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.9 },
    { url: `${base}/posts`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.8 },
    { url: `${base}/en/posts`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.7 },
    { url: `${base}/projects`, lastModified: now, changeFrequency: 'monthly' as const, priority: 0.8 },
    { url: `${base}/en/projects`, lastModified: now, changeFrequency: 'monthly' as const, priority: 0.7 },
    ...entryURLs(base, 'post', 'posts', now),
    ...entryURLs(base, 'project', 'projects', now),
    ...READING,
  ];
}
