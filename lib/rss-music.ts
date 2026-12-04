/**
 * RSS 音乐订阅的纯函数层：URL 校验（含 SSRF 基本防护）与 feed 解析。
 * API 路由和回归脚本共用这一层，避免浏览器端重复实现 XML 解析。
 */
import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';

export type FeedTrack = { src: string; title: string; artist?: string };
export type ParsedFeed = { title: string; tracks: FeedTrack[] };

export const MAX_FEED_URL = 2000;
export const MAX_FEED_BYTES = 8 * 1024 * 1024;
export const MAX_FEED_ITEMS = 200;

const AUDIO_EXT = /\.(?:mp3|m4a|aac|ogg|oga|opus|wav|flac|webm|mp4|m4b)(?:[?#]|$)/i;

export class FeedUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FeedUrlError';
  }
}

function safeChar(code: number): string {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return '';
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
}

function decodeEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => safeChar(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => safeChar(parseInt(dec, 10)))
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&');
}

/** CDATA 里的内容不该再解实体（"AT&amp;T" 在 CDATA 里就是字面量），先占位再还原 */
function normalizeXml(xml: string): string {
  const blocks: string[] = [];
  const marked = xml.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_m, text: string) => {
    blocks.push(text);
    return `\u0001${blocks.length - 1}\u0001`;
  });
  return decodeEntities(marked).replace(/\u0001(\d+)\u0001/g, (_m, index: string) => blocks[Number(index)] ?? '');
}

function textOf(block: string, tag: string): string {
  const re = new RegExp(`<(?:[\\w.-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?${tag}\\s*>`, 'i');
  const inner = block.match(re)?.[1] ?? '';
  return inner.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function attr(tag: string, name: string): string {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = tag.match(re);
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim();
}

/** 只收音频 enclosure；图片封面之类的 tag 要跳过 */
function audioSrcFrom(tag: string, linkAttr: string): string {
  const src = attr(tag, linkAttr);
  if (!src) return '';
  const type = attr(tag, 'type').toLowerCase();
  const medium = attr(tag, 'medium').toLowerCase();
  const audio = AUDIO_EXT.test(src);
  if (type && !type.startsWith('audio/') && !audio) return '';
  if (medium && medium !== 'audio' && !audio) return '';
  if (!type && !medium && !audio) return '';
  return src;
}

function fileNameTitle(src: string): string {
  const tail = src.split(/[?#]/)[0]?.split('/').pop() ?? src;
  try {
    return decodeURIComponent(tail);
  } catch {
    return tail;
  }
}

/**
 * 解析 RSS 2.0 / RDF / Atom 里能直接播放的音频条目。
 * 相对地址按 feed 自己的 URL 解析；非音频 enclosure、非 http(s) 地址直接丢掉。
 */
export function parseMusicFeed(xml: string, baseUrl: string): ParsedFeed {
  const doc = normalizeXml(xml);
  const channel = doc.match(/<channel\b[\s\S]*?<\/channel>/i)?.[0] ?? doc;
  const title = textOf(channel, 'title') || textOf(doc, 'title') || 'RSS 订阅';
  const blocks = Array.from(doc.matchAll(/<(item|entry)\b[\s\S]*?<\/\1\s*>/gi)).map((m) => m[0]);
  const tracks: FeedTrack[] = [];
  const seen = new Set<string>();

  for (const block of blocks) {
    if (tracks.length >= MAX_FEED_ITEMS) break;

    let src = '';
    for (const tag of Array.from(block.matchAll(/<enclosure\b[^>]*>/gi)).map((m) => m[0])) {
      src = audioSrcFrom(tag, 'url');
      if (src) break;
    }
    if (!src) {
      for (const tag of Array.from(block.matchAll(/<media:content\b[^>]*>/gi)).map((m) => m[0])) {
        src = audioSrcFrom(tag, 'url');
        if (src) break;
      }
    }
    if (!src) {
      for (const tag of Array.from(block.matchAll(/<link\b[^>]*>/gi)).map((m) => m[0])) {
        if (!/\brel\s*=\s*["']?enclosure/i.test(tag)) continue;
        src = audioSrcFrom(tag, 'href');
        if (src) break;
      }
    }
    if (!src) continue;

    let absolute: string;
    try {
      absolute = new URL(src, baseUrl).toString();
    } catch {
      continue;
    }
    if (!/^https?:\/\//i.test(absolute) || seen.has(absolute)) continue;
    seen.add(absolute);

    const trackTitle = textOf(block, 'title') || fileNameTitle(absolute);
    const artist = textOf(block, 'itunes:author') || textOf(block, 'dc:creator') || textOf(block, 'author') || undefined;
    tracks.push({ src: absolute, title: trackTitle, artist });
  }

  return { title, tracks };
}

function hostOf(url: URL): string {
  const host = url.hostname.toLowerCase();
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

/** 公网 IP 判定：内网、环回、链路本地、保留段、文档示例段都不给过 */
export function isPublicIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return false;
    const [a, b, c] = parts;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    if (a === 192 && b === 0) return false;
    if (a === 198 && b === 51 && c === 100) return false;
    if (a === 203 && b === 0 && c === 113) return false;
    return true;
  }
  if (version === 6) {
    const v = ip.toLowerCase();
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicIp(mapped[1]);
    if (v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd')) return false;
    if (/^fe[89ab]/.test(v)) return false;
    if (v.startsWith('2001:db8')) return false;
    return true;
  }
  return false;
}

/** 同步校验：协议、长度、账号密码、字面量 IP */
export function validateFeedUrl(input: string): URL {
  const raw = input.trim();
  if (!raw) throw new FeedUrlError('地址不能为空');
  if (raw.length > MAX_FEED_URL) throw new FeedUrlError('地址太长');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new FeedUrlError('地址格式不对');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new FeedUrlError('只支持 http / https');
  if (url.username || url.password) throw new FeedUrlError('地址里不能带账号密码');
  const host = hostOf(url);
  if (!host) throw new FeedUrlError('地址缺少域名');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new FeedUrlError('不支持本机地址');
  }
  if (isIP(host) && !isPublicIp(host)) throw new FeedUrlError('不支持内网地址');
  return url;
}

/** 异步校验：域名解析出来的 IP 也必须是公网，挡 DNS 指回内网的情况 */
export async function assertPublicFeedUrl(input: string | URL): Promise<URL> {
  const url = input instanceof URL ? validateFeedUrl(input.toString()) : validateFeedUrl(input);
  const host = hostOf(url);
  if (isIP(host)) return url;
  let addresses: { address: string }[];
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    throw new FeedUrlError('域名解析失败');
  }
  if (!addresses.length || addresses.some((entry) => !isPublicIp(entry.address))) {
    throw new FeedUrlError('域名指向内网地址');
  }
  return url;
}
