import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { Analytics } from '@vercel/analytics/next';
import type { Locale } from '@/config/site';
import TranslationGuard from '@/components/TranslationGuard';
import AiChatWidget from '@/components/AiChatWidget';
import { localeAlternates } from '@/lib/i18n';
import { buildLayoutMetadata } from '@/lib/locale-layout';
import '../globals.css';

// 自托管字体：避免构建时依赖 Google Fonts 网络请求（Vercel 构建曾因此失败）
const sans = localFont({ src: '../fonts/dm-sans-latin.woff2', weight: '400 700', variable: '--font-sans', display: 'swap' });
const mono = localFont({
  src: [
    { path: '../fonts/dm-mono-400-latin.woff2', weight: '400', style: 'normal' },
    { path: '../fonts/dm-mono-500-latin.woff2', weight: '500', style: 'normal' },
  ],
  variable: '--font-mono',
  display: 'swap',
});

export function generateStaticParams(): { lang: Locale }[] {
  return [{ lang: 'zh' }, { lang: 'en' }];
}

export async function generateMetadata({ params }: { params: { lang: Locale } }): Promise<Metadata> {
  return buildLayoutMetadata(params.lang === 'en' ? 'en' : 'zh');
}

/**
 * 整站只有一间屋子：没有导航栏、没有页脚，页面就是场景本身。
 * 语言切换、作品、手稿、关于都收在房间内部。
 */
export default function LangLayout({ children, params }: { children: React.ReactNode; params: { lang: Locale } }) {
  const locale: Locale = params.lang === 'en' ? 'en' : 'zh';
  const alt = localeAlternates('/');

  return (
    <html lang={locale === 'en' ? 'en' : 'zh-CN'} suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;500;600;700&display=swap" rel="stylesheet" />
        <link rel="alternate" hrefLang="zh-CN" href={alt.zh} />
        <link rel="alternate" hrefLang="en" href={alt.en} />
        <link rel="alternate" hrefLang="x-default" href={alt.zh} />
      </head>
      <body className={`${sans.variable} ${mono.variable}`}>
        <TranslationGuard />
        {children}
        <AiChatWidget locale={locale} />
        <Analytics />
      </body>
    </html>
  );
}
