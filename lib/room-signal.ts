'use client';

/**
 * 扫二维码关注公众号后点按钮充电。
 * 屋外是否真的关注无法从浏览器验证，这里是玩家自证的一次确认动作。
 */
import { recordSignal } from '@/components/room/room-state';
import { sendRoomCommand } from '@/lib/room-bus';

/** 扫码关注后点按钮回电，并让配电箱的小灯亮一下 */
export function chargeByFollowing(): void {
  recordSignal();
  sendRoomCommand({ type: 'breaker.pulse' });
}
