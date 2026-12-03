'use client';

/**
 * 扫二维码关注公众号后点按钮充电。
 * 屋外是否真的关注无法从浏览器验证，按天给固定次数当作每日打卡。
 */
import { recordSignal } from '@/components/room/room-state';
import { sendRoomCommand } from '@/lib/room-bus';

/**
 * 扫码关注后点按钮回电，并让配电箱的小灯亮一下。
 * 每天最多 5 次、每次 12%；今天的次数用尽就不再回电、也不再亮灯。
 * 返回这次是否真的充了电。
 */
export function chargeByFollowing(): boolean {
  const charged = recordSignal();
  if (charged) sendRoomCommand({ type: 'breaker.pulse' });
  return charged;
}
