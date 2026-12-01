'use client';

/**
 * 电脑指令的投递箱。
 *
 * 桌面平时只是把画面藏起来、组件一直挂载着，所以指令通常当场就被领走执行。
 * 这里只兜首帧还没挂载的极短窗口：指令先排队，挂载后一次性领走，不会丢。
 */
import type { PcCommand } from '@/lib/room-bus';

let pending: PcCommand[] = [];
const listeners = new Set<(command: PcCommand) => void>();

/** 电脑已经开着就直接派发，否则排队等它起来 */
export function emitPcCommand(command: PcCommand): void {
  if (listeners.size > 0) {
    listeners.forEach((listener) => listener(command));
    return;
  }
  pending.push(command);
  // 排太久说明电脑一直没开，丢老指令，别让下次开电脑时一次放一串
  if (pending.length > 8) pending = pending.slice(-8);
}

export function subscribePcCommands(listener: (command: PcCommand) => void): () => void {
  listeners.add(listener);
  if (pending.length) {
    const queued = pending;
    pending = [];
    queued.forEach((command) => listener(command));
  }
  return () => {
    listeners.delete(listener);
  };
}

/** 电脑关了：没领走的指令就作废 */
export function clearPcQueue(): void {
  pending = [];
}
