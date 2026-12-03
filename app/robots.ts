import type { MetadataRoute } from 'next';
import { siteConfig } from '@/config/site';

/**
 * 只挡接口和 JSON 直出，不挡 /_next/：
 * Google 渲染页面需要抓到 /_next/static 下的 JS 与 CSS，
 * 挡掉会让以 canvas 为主的首页被判定为空页。
 * 也不再写 Crawl-delay —— Google 不认，Bing 认了反而拖慢抓取。
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: '*', allow: '/', disallow: ['/api/', '/*.json$'] },
      { userAgent: 'GPTBot', allow: '/' },
      { userAgent: 'ChatGPT-User', allow: '/' },
      { userAgent: 'CCBot', allow: '/' },
      { userAgent: 'anthropic-ai', allow: '/' },
      { userAgent: 'PerplexityBot', allow: '/' },
    ],
    sitemap: `${siteConfig.url}/sitemap.xml`,
    host: siteConfig.url,
  };
}
