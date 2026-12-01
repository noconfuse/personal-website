'use client';

/**
 * 桌上那台电脑自己的电池。
 *
 * 和屋里的电（room-state 的 power）是两回事：
 * 屋里那套是顶灯、配电箱、P-9 共用的；这台机器有一块独立的电芯，
 * 用电脑的时候掉的是它自己的电，房屋电量不动。
 * 唯一的关系是：屋里还有电时，它插在墙上慢慢回一点。
 */
import { useSyncExternalStore } from 'react';

const KEY = 'luma.pc.power.v1';
/** 第一次见到这台机器时，电芯还剩这么多 */
const START = 72;
/** 屋里还有电时，每分钟回多少 */
const TRICKLE_PER_MINUTE = 0.6;

let value = START;
let loaded = false;
const listeners = new Set<() => void>();

function clamp(next: number): number {
  return Math.max(0, Math.min(100, Math.round(next * 10) / 10));
}

function commit(next: number): void {
  const clamped = clamp(next);
  if (clamped === value) return;
  value = clamped;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(KEY, String(clamped));
    } catch {
      // 隐私模式写不进去：本次会话照样能用
    }
  }
  listeners.forEach((listener) => listener());
}

export function initComputerPower(): void {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw === null ? NaN : Number(raw);
    if (Number.isFinite(parsed)) value = clamp(parsed);
  } catch {
    // 读不出来就按默认电量开始
  }
}

export function getComputerPower(): number {
  return value;
}

/** 电脑没电了：屏幕点不亮，应用也开不了 */
export function isComputerDead(): boolean {
  return value <= 0.05;
}

/** 用电脑：开应用、放歌、跑程序都从这块电芯里扣 */
export function drainComputer(amount: number): void {
  initComputerPower();
  const cost = Number(amount);
  if (!Number.isFinite(cost) || cost <= 0) return;
  commit(value - cost);
}

/** 插在墙上回电：由房间层在「屋里有电」时按分钟调用 */
export function trickleComputer(minutes: number): void {
  initComputerPower();
  if (!Number.isFinite(minutes) || minutes <= 0) return;
  commit(value + minutes * TRICKLE_PER_MINUTE);
}

export function chargeComputer(amount: number): void {
  initComputerPower();
  commit(value + (Number(amount) || 0));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useComputerPower(): number {
  return useSyncExternalStore(subscribe, getComputerPower, () => START);
}
