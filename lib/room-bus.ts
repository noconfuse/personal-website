'use client';

/** 房间中控指令：终端、AI 对话、未来的自动化都通过同一个总线驱动场景 */
export type RoomCommand =
  | { type: 'robot.say'; text: string }
  | { type: 'robot.turn'; degrees: number }
  | { type: 'robot.wave' }
  | { type: 'robot.setCore'; color: string }
  | { type: 'robot.reset' }
  | { type: 'room.light'; level: number }
  | { type: 'room.flicker' }
  | { type: 'breaker.pulse' };

export function sendRoomCommand(command: RoomCommand): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('room:command', { detail: command }));
}
