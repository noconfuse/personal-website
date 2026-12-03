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
  ];
}
