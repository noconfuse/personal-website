'use client';

/**
 * 坐标链接的收发：
 * - 访客打开 /?lit=<beacon> → 上报一次，服务端按 IP 去重
 * - 房主自己进屋 → 读回累计信号，回电的活交给 room-state
 *
 * 这里只做网络往返和 URL 清理，正当性判断在服务端。
 */
import { getRoomState, recordOutsideSignals } from '@/components/room/room-state';

const PARAM = 'lit';

/** 清掉地址栏里的坐标，避免转发时把自己当成访客反复上报 */
function stripBeaconParam(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has(PARAM)) return;
  url.searchParams.delete(PARAM);
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
}

/** 页面挂载后调用一次：访客上报 + 房主读回 */
export async function syncRoomBeacon(): Promise<void> {
  if (typeof window === 'undefined') return;
  const incoming = new URL(window.location.href).searchParams.get(PARAM)?.trim() ?? '';
  if (incoming) {
    stripBeaconParam();
    try {
      await fetch('/api/signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: incoming }),
      });
    } catch {
      // 网络不通不影响房间本身，下次打开还会再试
    }
  }

  const own = getRoomState().beacon;
  if (!own) return;
  try {
    const response = await fetch(`/api/signal?token=${encodeURIComponent(own)}`, { cache: 'no-store' });
    if (!response.ok) return;
    const data = (await response.json()) as { visits?: unknown };
    if (typeof data.visits === 'number') recordOutsideSignals(data.visits);
  } catch {
    // 同上：读不到就维持本地状态
  }
}

/** 配电箱面板用：生成可以发给别人的完整链接 */
export function roomBeaconLink(): string {
  if (typeof window === 'undefined') return '';
  const beacon = getRoomState().beacon;
  if (!beacon) return '';
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set(PARAM, beacon);
  return url.toString();
}
