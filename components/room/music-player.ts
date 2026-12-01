/**
 * 房间级音乐播放器：音频元素挂在 document.body 上，不随桌面窗口卸载。
 * 关掉电脑回到房间，音乐仍然从 3D 场景里电脑的位置继续放。
 * 真正的空间化由 build.ts 里的 THREE.PositionalAudio 负责，这里只把元素交出去。
 * 模块顶层不触碰 window，服务端调用安全。
 */
import { useSyncExternalStore } from 'react';

export type MusicTrack = { src: string; title: string; artist?: string };

/** 场景侧提供的接入点：把音频元素挂到电脑的 PositionalAudio 上 */
export type MusicSink = {
  attach: (element: HTMLAudioElement) => boolean;
  resume: () => void;
};

let sink: MusicSink | null = null;

export function setMusicSink(next: MusicSink | null): void {
  sink = next;
  if (next && audio) next.attach(audio);
}

export type MusicState = {
  tracks: MusicTrack[];
  index: number;
  playing: boolean;
  time: number;
  duration: number;
  /** 空字符串表示正常；'fail' 表示这一首放不出来 */
  error: '' | 'fail';
};

const SERVER_STATE: MusicState = { tracks: [], index: 0, playing: false, time: 0, duration: 0, error: '' };
let state: MusicState = SERVER_STATE;
const listeners = new Set<() => void>();
let audio: HTMLAudioElement | null = null;
let loadPromise: Promise<void> | null = null;
/** 连续放不出来的曲目数：用来判断是单曲坏了，还是整张清单都不对 */
let failStreak = 0;

function commit(patch: Partial<MusicState>): void {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

function normalizeTracks(input: unknown): MusicTrack[] {
  if (!input || typeof input !== 'object') return [];
  const raw = Array.isArray((input as { tracks?: unknown }).tracks)
    ? (input as { tracks: unknown[] }).tracks
    : Array.isArray(input) ? input as unknown[] : [];
  return raw.map((item, index) => {
    if (typeof item === 'string') return { src: item, title: item.split('/').pop() ?? `Track ${index + 1}` };
    if (!item || typeof item !== 'object') return null;
    const data = item as Record<string, unknown>;
    if (typeof data.src !== 'string') return null;
    return {
      src: data.src,
      title: typeof data.title === 'string' ? data.title : data.src.split('/').pop() ?? `Track ${index + 1}`,
      artist: typeof data.artist === 'string' ? data.artist : undefined,
    };
  }).filter((item): item is MusicTrack => Boolean(item));
}

function ensureAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined') return null;
  if (audio) return audio;
  const el = new Audio();
  el.preload = 'metadata';
  el.style.display = 'none';
  document.body.appendChild(el);
  el.addEventListener('timeupdate', () => commit({ time: el.currentTime }));
  el.addEventListener('loadedmetadata', () => commit({ duration: Number.isFinite(el.duration) ? el.duration : 0 }));
  el.addEventListener('ended', () => next());
  el.addEventListener('error', () => {
    if (!state.playing) return;
    // 这一首放不出来就往下走一首；整张清单都试过了才认输
    failStreak += 1;
    if (failStreak < state.tracks.length) {
      next();
      return;
    }
    failStreak = 0;
    commit({ playing: false, error: 'fail' });
  });
  audio = el;
  sink?.attach(el);
  return el;
}

function setSource(index: number): void {
  const el = ensureAudio();
  const track = state.tracks[index];
  if (!el || !track) return;
  el.src = track.src;
  el.load();
}

/** 首次打开播放器时读清单；重复调用复用同一个 Promise */
export function loadTracks(): Promise<void> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const response = await fetch('/music/tracks.json');
      const data = response.ok ? await response.json() : null;
      commit({ tracks: normalizeTracks(data) });
    } catch {
      commit({ tracks: [] });
    }
  })();
  return loadPromise;
}

export function play(index?: number): void {
  const el = ensureAudio();
  if (!el) return;
  // 从停住的状态重新开始放：之前那些失败记录不算了
  if (!state.playing) failStreak = 0;
  const target = index ?? state.index;
  const track = state.tracks[target];
  if (!track) return;
  if (target !== state.index || !el.src) {
    commit({ index: target, time: 0, duration: 0 });
    setSource(target);
  }
  sink?.resume();
  sink?.attach(el);
  commit({ playing: true, error: '' });
  void el.play().then(
    () => { failStreak = 0; },
    () => commit({ playing: false, error: 'fail' }),
  );
}

export function pause(): void {
  audio?.pause();
  if (state.playing) commit({ playing: false });
}

export function toggle(): void {
  if (state.playing) pause(); else play();
}

export function next(): void {
  if (!state.tracks.length) return;
  const index = (state.index + 1) % state.tracks.length;
  const wasPlaying = state.playing;
  commit({ index, time: 0, duration: 0 });
  setSource(index);
  if (wasPlaying) play(index);
}

export function prev(): void {
  if (!state.tracks.length) return;
  const index = (state.index - 1 + state.tracks.length) % state.tracks.length;
  const wasPlaying = state.playing;
  commit({ index, time: 0, duration: 0 });
  setSource(index);
  if (wasPlaying) play(index);
}

export function seek(time: number): void {
  if (!audio) return;
  audio.currentTime = time;
  commit({ time });
}

export function setVolume(value: number): void {
  if (audio) audio.volume = Math.min(1, Math.max(0, value));
}

export function setMuted(value: boolean): void {
  if (audio) audio.muted = value;
}

/** 恢复上次选中的曲目，但不自动播放（浏览器策略） */
export function restoreTrack(index: number): void {
  if (index === state.index) return;
  commit({ index, time: 0, duration: 0 });
  if (audio) setSource(index);
}

export function subscribeMusic(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getMusicState(): MusicState {
  return state;
}

export function useMusic(): MusicState {
  return useSyncExternalStore(subscribeMusic, getMusicState, () => SERVER_STATE);
}

/**
 * 只关心「在不在放」的地方用这个：
 * 返回布尔值，进度条每秒变几次也不会把整个房间重画一遍。
 */
export function useMusicPlaying(): boolean {
  return useSyncExternalStore(
    subscribeMusic,
    () => state.playing,
    () => false,
  );
}

/** 正在放的曲名：只在换歌时变，用来在房间里标一句「声音是从那台电脑来的」 */
export function useMusicTitle(): string {
  return useSyncExternalStore(
    subscribeMusic,
    () => state.tracks[state.index]?.title ?? '',
    () => '',
  );
}

/** 离开房间时清空，避免音频元素残留 */
export function disposeMusic(): void {
  if (audio) {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    audio.remove();
    audio = null;
  }
  loadPromise = null;
  failStreak = 0;
  state = SERVER_STATE;
  listeners.forEach((listener) => listener());
}
