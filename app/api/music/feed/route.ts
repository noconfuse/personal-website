import { NextRequest } from 'next/server';
import {
  assertPublicFeedUrl,
  FeedUrlError,
  MAX_FEED_BYTES,
  parseMusicFeed,
  validateFeedUrl,
  type ParsedFeed,
} from '@/lib/rss-music';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CACHE_TTL = 5 * 60 * 1000;
const cache = new Map<string, { at: number; data: ParsedFeed }>();

function decodeBody(bytes: Buffer): string {
  const head = bytes.subarray(0, 256).toString('latin1');
  const declared = head.match(/encoding\s*=\s*["']([\w-]+)["']/i)?.[1]?.toLowerCase() ?? 'utf-8';
  try {
    return new TextDecoder(declared).decode(bytes);
  } catch {
    return bytes.toString('utf8');
  }
}

/** 每一步跳转都重新校验目标地址，避免域名绕一圈指回内网 */
async function fetchFeed(input: string): Promise<{ text: string; final: URL }> {
  let current = await assertPublicFeedUrl(input);
  for (let hop = 0; hop < 4; hop += 1) {
    const response = await fetch(current, {
      redirect: 'manual',
      cache: 'no-store',
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; LumaRoom/1.0; +https://deerblock.cn)',
        accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5',
      },
      signal: AbortSignal.timeout(10000),
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) throw new Error('订阅跳转缺少目标');
      current = new URL(location, current);
      continue;
    }
    if (!response.ok) throw new Error(`订阅返回 ${response.status}`);
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType && !/xml|rss|atom|text\/plain|octet-stream/i.test(contentType)) {
      throw new Error('这个地址不是 RSS 订阅');
    }

    const reader = response.body?.getReader();
    if (!reader) throw new Error('订阅没有内容');
    const chunks: Buffer[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_FEED_BYTES) {
        await reader.cancel();
        throw new Error('订阅内容太大');
      }
      chunks.push(Buffer.from(value));
    }
    return { text: decodeBody(Buffer.concat(chunks)), final: current };
  }
  throw new Error('订阅跳转次数太多');
}

function failureOf(error: unknown): { status: number; error: string } {
  if (error instanceof FeedUrlError) return { status: 400, error: error.message };
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || /timeout|abort/i.test(error.message)) {
      return { status: 504, error: '订阅读取超时' };
    }
    if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(error.message)) {
      return { status: 502, error: '域名解析失败' };
    }
    return { status: 502, error: error.message.slice(0, 120) };
  }
  return { status: 502, error: '订阅读取失败' };
}

/** 用户粘贴自己的 RSS 地址：服务端代抓一次，前端只拿解析好的音频直链 */
export async function POST(request: NextRequest) {
  let url = '';
  try {
    const body = (await request.json()) as { url?: unknown };
    url = typeof body.url === 'string' ? body.url.trim() : '';
  } catch {
    return Response.json({ error: '请求格式不对' }, { status: 400 });
  }

  try {
    validateFeedUrl(url);
    const cached = cache.get(url);
    if (cached && Date.now() - cached.at < CACHE_TTL) {
      return Response.json({ ...cached.data, cached: true });
    }

    const { text, final } = await fetchFeed(url);
    const parsed = parseMusicFeed(text, final.toString());
    if (!parsed.tracks.length) {
      return Response.json({ error: '这个订阅里没有找到可播放的音频' }, { status: 422 });
    }
    cache.set(url, { at: Date.now(), data: parsed });
    if (cache.size > 100) {
      const oldest = Array.from(cache.entries()).sort((a, b) => a[1].at - b[1].at)[0];
      if (oldest) cache.delete(oldest[0]);
    }
    return Response.json(parsed);
  } catch (error) {
    const failure = failureOf(error);
    return Response.json(failure, { status: failure.status });
  }
}
