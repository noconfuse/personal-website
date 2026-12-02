import { createHash } from 'node:crypto';
import { NextRequest } from 'next/server';
import { storeGet, storeIncr, storeSetOnce } from '@/lib/shared-store';

export const runtime = 'nodejs';

/** 房主链接里的坐标：/ ?lit=<token>。随机串，不是身份，泄露了也只是给别人充电。 */
const TOKEN_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;
const DEDUPE_TTL_SECONDS = 24 * 60 * 60;

function clientIp(request: NextRequest): string {
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || request.headers.get('x-real-ip')?.trim()
    || 'anonymous';
}

/** IP 只用来去重，不落库，存哈希就够 */
function ipFingerprint(ip: string): string {
  return createHash('sha256').update(ip).digest('hex').slice(0, 24);
}

function countKey(token: string): string {
  return `p9:signal:${token}`;
}

/** 访客打开带坐标的链接时调用：同一 IP 24 小时只算一次 */
export async function POST(request: NextRequest) {
  let token = '';
  try {
    const body = (await request.json()) as { token?: unknown };
    token = typeof body.token === 'string' ? body.token.trim() : '';
  } catch {
    return Response.json({ error: 'bad request' }, { status: 400 });
  }
  if (!TOKEN_PATTERN.test(token)) {
    return Response.json({ error: 'invalid token' }, { status: 400 });
  }

  const dedupeKey = `p9:signal:${token}:seen:${ipFingerprint(clientIp(request))}`;
  const firstVisit = await storeSetOnce(dedupeKey, '1', DEDUPE_TTL_SECONDS);
  const visits = firstVisit ? await storeIncr(countKey(token)) : Number(await storeGet(countKey(token)) ?? 0);
  return Response.json({ ok: true, counted: firstVisit, visits });
}

/** 房主读回自己被多少人循着坐标找到过 */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token') ?? '';
  if (!TOKEN_PATTERN.test(token)) {
    return Response.json({ visits: 0 }, { status: 400 });
  }
  const visits = Number(await storeGet(countKey(token)) ?? 0);
  return Response.json({ visits });
}
