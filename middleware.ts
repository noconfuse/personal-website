import { NextRequest, NextResponse } from 'next/server';

/**
 * 中文保持根路径（/ /projects /posts /about），内部 rewrite 到 /zh 前缀；
 * 英文使用 /en 前缀（内部一致）。浏览器 URL 不变。
 *
 * /zh/* 只是内部目标，不作为公开地址：直接访问时 301 到无前缀版本，
 * 避免同一内容出现两个可抓取 URL（GSC 的「备用网页」）。
 */
const PUBLIC_FILE = /\.(.*)$/;

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // /zh 与 /zh/* 属于内部重写目标：对外的正式地址是不带前缀的那个
  if (pathname === '/zh' || pathname.startsWith('/zh/')) {
    const url = request.nextUrl.clone();
    url.pathname = pathname.slice(3) || '/';
    return NextResponse.redirect(url, 301);
  }

  // 跳过 API、静态文件、英文前缀
  if (
    pathname.startsWith('/api') ||
    pathname.startsWith('/en') ||
    pathname.startsWith('/_next') ||
    pathname === '/rss.xml' ||
    pathname === '/sitemap.xml' ||
    pathname === '/robots.txt' ||
    PUBLIC_FILE.test(pathname)
  ) {
    return NextResponse.next();
  }

  const url = request.nextUrl.clone();
  const trimmed = pathname === '/' ? '' : pathname;
  url.pathname = `/zh${trimmed}`;
  return NextResponse.rewrite(url);
}

export const config = {
  // 排除常见静态资源
  matcher: ['/((?!_next|favicon.ico|icon.svg|og-image.png|site.webmanifest|apple-touch-icon.png|robots.txt|sitemap.xml|rss.xml|api/|.*\\..*$).*)']
};
