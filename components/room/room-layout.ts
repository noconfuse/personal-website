'use client';

import type { SceneRunResult } from './scene-descriptors';

const STORAGE_KEY = 'luma.room.layout.v1';
const MAX_VERSIONS = 20;

export type LayoutVersion = SceneRunResult & { id: string; seq?: number };

export type LayoutState = {
  version: 1;
  activeId: string | null;
  versions: LayoutVersion[];
};

function emptyState(): LayoutState {
  return { version: 1, activeId: null, versions: [] };
}

export function getLayoutState(): LayoutState {
  if (typeof window === 'undefined') return emptyState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    const data = JSON.parse(raw) as Partial<LayoutState>;
    if (data.version !== 1 || !Array.isArray(data.versions)) return emptyState();
    const versions = data.versions.slice(0, MAX_VERSIONS).filter((item): item is LayoutVersion => {
      return Boolean(item && typeof item.id === 'string' && Array.isArray(item.objects));
    });
    // activeId 显式为 null = 玩家退到了空场景，必须保留，不能当成损坏数据跳回最新版
    const activeId = data.activeId === null
      ? null
      : typeof data.activeId === 'string' && versions.some((item) => item.id === data.activeId)
        ? data.activeId
        : versions[0]?.id ?? null;
    return { version: 1, activeId, versions };
  } catch {
    return emptyState();
  }
}

/** 版本显示号；兼容还没写 seq 的旧存档 */
export function versionLabel(state: LayoutState, item: LayoutVersion): string {
  return `v${item.seq ?? state.versions.length - state.versions.indexOf(item)}`;
}

function save(state: LayoutState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 存储写满时只在当前页生效
  }
  window.dispatchEvent(new CustomEvent('room:layout', { detail: state }));
}

export function getActiveLayout(): LayoutVersion | null {
  const state = getLayoutState();
  return state.versions.find((item) => item.id === state.activeId) ?? null;
}

export function saveLayoutVersion(result: SceneRunResult): LayoutVersion {
  const state = getLayoutState();
  const id = `v${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const seq = state.versions.reduce((max, item) => Math.max(max, item.seq ?? 0), 0) + 1;
  const version: LayoutVersion = { ...result, id, seq };
  const versions = [version, ...state.versions].slice(0, MAX_VERSIONS);
  save({ version: 1, activeId: id, versions });
  return version;
}

/** 撤销到上一版；已经退到空场景就停住，绝不回绕到最新版。 */
export function undoLayout(): LayoutVersion | null {
  const state = getLayoutState();
  const index = state.versions.findIndex((item) => item.id === state.activeId);
  if (index < 0) return null;
  const next = state.versions[index + 1] ?? null;
  save({ version: 1, activeId: next?.id ?? null, versions: state.versions });
  return next;
}

/** 从任意旧版回到最新一版，让撤销可逆。 */
export function redoLayout(): LayoutVersion | null {
  const state = getLayoutState();
  const newest = state.versions[0] ?? null;
  if (!newest) return null;
  if (state.activeId !== newest.id) save({ version: 1, activeId: newest.id, versions: state.versions });
  return newest;
}

/**
 * 直接切到指定版本；id 传 null 表示回到原始版（空白屋子）。
 * 只改 activeId，版本历史一律保留，所以从原始版还能再点回任意改造版。
 * 传了不存在的 id 就当没点，避免误清空。
 */
export function selectLayout(id: string | null): LayoutVersion | null {
  if (id === null) {
    const state = getLayoutState();
    save({ version: 1, activeId: null, versions: state.versions });
    return null;
  }
  const state = getLayoutState();
  const target = state.versions.find((item) => item.id === id);
  if (!target) return state.versions.find((item) => item.id === state.activeId) ?? null;
  if (state.activeId !== id) save({ version: 1, activeId: id, versions: state.versions });
  return target;
}

export function clearLayout(): void {
  save(emptyState());
}

/** 当前生效物件带来的额外耗电（每小时）。 */
export function layoutDraw(): number {
  return getActiveLayout()?.draw ?? 0;
}
