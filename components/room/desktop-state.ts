/**
 * 桌面状态持久化：窗口、终端、编辑器、音乐选择。
 * 下次进房间时，那台旧机器还停在你离开时的样子。
 */
import type { OutputLine } from './terminal-fs';

const KEY = 'luma.desktop.v1';

export type DesktopState = {
  open: string[];
  /** 每个窗口最后停的位置，下次进来还在原地 */
  positions: Record<string, { x: number; y: number }>;
  /** 每个窗口被拖成多大 */
  sizes: Record<string, { w: number; h: number }>;
  terminal: { cwd: string; unlocked: boolean; history: string[]; lines: OutputLine[] };
  /** mode 是编辑器文件 id；files 存白名单里的其他源码文件 */
  editor: { mode: string; html: string; robot: string; files: Record<string, string> };
  music: { trackIndex: number };
  explorerFolder: string;
  browserTab: string;
};

export function emptyDesktop(): DesktopState {
  return {
    open: [],
    positions: {},
    sizes: {},
    terminal: { cwd: '/home/luma', unlocked: false, history: [], lines: [] },
    editor: { mode: 'html', html: '', robot: '', files: {} },
    music: { trackIndex: 0 },
    explorerFolder: 'home',
    browserTab: 'archive',
  };
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** 窗口位置：只收有限的数字，坏数据直接丢掉，别把窗口摆到屏幕外面 */
function readPositions(input: unknown): Record<string, { x: number; y: number }> {
  if (!input || typeof input !== 'object') return {};
  const out: Record<string, { x: number; y: number }> = {};
  for (const [id, value] of Object.entries(input as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const point = value as Record<string, unknown>;
    const x = Number(point.x);
    const y = Number(point.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    out[id] = { x: Math.round(x), y: Math.round(y) };
  }
  return out;
}

/** 窗口尺寸：同样只收有限的数字 */
function readSizes(input: unknown): Record<string, { w: number; h: number }> {
  if (!input || typeof input !== 'object') return {};
  const out: Record<string, { w: number; h: number }> = {};
  for (const [id, value] of Object.entries(input as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const box = value as Record<string, unknown>;
    const w = Number(box.w);
    const h = Number(box.h);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) continue;
    out[id] = { w: Math.round(w), h: Math.round(h) };
  }
  return out;
}

/** 额外源码文件：只收字符串，坏数据不要带进编辑器 */
function readFiles(input: unknown): Record<string, string> {
  if (!input || typeof input !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [id, value] of Object.entries(input as Record<string, unknown>)) {
    if (typeof value === 'string') out[id] = value;
  }
  return out;
}

function normalize(input: unknown): DesktopState | null {
  if (!input || typeof input !== 'object') return null;
  const data = input as Record<string, unknown>;
  const term = (data.terminal ?? {}) as Record<string, unknown>;
  const editor = (data.editor ?? {}) as Record<string, unknown>;
  const music = (data.music ?? {}) as Record<string, unknown>;
  const lines = Array.isArray(term.lines)
    ? (term.lines as unknown[])
      .filter((line): line is OutputLine => Boolean(line) && typeof line === 'object' && typeof (line as OutputLine).text === 'string')
      .slice(-80)
      .map((line) => ({ text: line.text, tone: line.tone }))
    : [];
  return {
    open: Array.isArray(data.open) ? (data.open as unknown[]).filter((id): id is string => typeof id === 'string') : [],
    positions: readPositions(data.positions),
    sizes: readSizes(data.sizes),
    terminal: {
      cwd: asString(term.cwd, '/home/luma'),
      unlocked: asBool(term.unlocked, false),
      history: Array.isArray(term.history) ? (term.history as unknown[]).filter((h): h is string => typeof h === 'string').slice(0, 60) : [],
      lines,
    },
    editor: {
      mode: typeof editor.mode === 'string' && editor.mode ? editor.mode : 'html',
      html: asString(editor.html, ''),
      robot: asString(editor.robot, ''),
      files: readFiles(editor.files),
    },
    music: { trackIndex: Math.max(0, Math.floor(Number(music.trackIndex) || 0)) },
    explorerFolder: asString(data.explorerFolder, 'home'),
    browserTab: asString(data.browserTab, 'archive'),
  };
}

export function loadDesktop(): DesktopState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    return normalize(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveDesktop(state: DesktopState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // 隐私模式或写满：忽略，当前会话继续可用
  }
}

export function clearDesktop(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
