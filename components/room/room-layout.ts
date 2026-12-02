'use client';

import type { SceneRunResult } from './scene-descriptors';

const STORAGE_KEY = 'luma.room.layout.v1';
const MAX_VERSIONS = 20;

export type LayoutVersion = SceneRunResult & { id: string };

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
    const activeId = typeof data.activeId === 'string' && versions.some((item) => item.id === data.activeId)
      ? data.activeId
      : versions[0]?.id ?? null;
    return { version: 1, activeId, versions };
  } catch {
    return emptyState();
  }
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
  const version: LayoutVersion = { ...result, id };
  const versions = [version, ...state.versions].slice(0, MAX_VERSIONS);
  save({ version: 1, activeId: id, versions });
  return version;
}

/** 撤销到上一版；已经是第一版就清空场景。 */
export function undoLayout(): LayoutVersion | null {
  const state = getLayoutState();
  const index = state.versions.findIndex((item) => item.id === state.activeId);
  const next = index >= 0 ? state.versions[index + 1] ?? null : state.versions[0] ?? null;
  save({ version: 1, activeId: next?.id ?? null, versions: state.versions });
  return next;
}

export function clearLayout(): void {
  save(emptyState());
}

/** 当前生效物件带来的额外耗电（每小时）。 */
export function layoutDraw(): number {
  return getActiveLayout()?.draw ?? 0;
}
