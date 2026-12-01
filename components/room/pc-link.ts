'use client';

/**
 * P-9 和那台电脑之间的蓝牙链路。
 *
 * 它俩不是一体的：P-9 要操作电脑上的东西，得先连上。
 * 蓝牙关掉、或者开了飞行模式，链路就断，P-9 够不到那台机器——
 * 这时候它会照实说连不上，而不是假装按了按钮。
 */
import { useSyncExternalStore } from 'react';

const KEY = 'luma.pc.link.v1';

export type PcLinkState = {
  /** 电脑的蓝牙开关 */
  bluetooth: boolean;
  /** 飞行模式：一开就把所有无线都掐掉 */
  airplane: boolean;
};

const SERVER_STATE: PcLinkState = { bluetooth: true, airplane: false };

let state: PcLinkState = SERVER_STATE;
let loaded = false;
const listeners = new Set<() => void>();

function persist(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // 写不进去也不影响本次会话
  }
}

function commit(patch: Partial<PcLinkState>): void {
  const next = { ...state, ...patch };
  if (next.bluetooth === state.bluetooth && next.airplane === state.airplane) return;
  state = next;
  persist();
  listeners.forEach((listener) => listener());
}

export function initPcLink(): void {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return;
    const data = JSON.parse(raw) as Partial<PcLinkState>;
    state = {
      bluetooth: data.bluetooth !== false,
      airplane: data.airplane === true,
    };
  } catch {
    // 坏掉的记录按默认值来
  }
}

/** P-9 现在能不能够到这台电脑 */
export function canReachComputer(): boolean {
  return state.bluetooth && !state.airplane;
}

export function setBluetooth(on: boolean): void {
  initPcLink();
  commit({ bluetooth: Boolean(on) });
}

export function setAirplane(on: boolean): void {
  initPcLink();
  commit({ airplane: Boolean(on) });
}

export function getPcLink(): PcLinkState {
  return state;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePcLink(): PcLinkState {
  return useSyncExternalStore(subscribe, getPcLink, () => SERVER_STATE);
}
