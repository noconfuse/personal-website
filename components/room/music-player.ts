/**
 * 房间级音乐播放器：音频元素挂在 document.body 上，不随桌面窗口卸载。
 * 关掉电脑回到房间，音乐仍然从 3D 场景里电脑的位置继续放。
 * 真正的空间化由 build.ts 里的 THREE.PositionalAudio 负责，这里只把元素交出去。
 * 模块顶层不触碰 window，服务端调用安全。
 */
import { useSyncExternalStore } from 'react';
import { fetchFeedTracks, type FeedFetchResult, type FeedTrack } from './music-feeds';

/** feed 是订阅名；本地曲目没有这个字段 */
export type MusicTrack = { src: string; title: string; artist?: string; feed?: string };

/** 场景侧提供的接入点：把音频元素挂到电脑的 PositionalAudio 上 */
export type MusicSink = {
  attach: (element: HTMLAudioElement) => boolean;
  resume: () => Promise<void> | void;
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
  /** 音量 0~1；P-9 和播放器面板改的是同一个值 */
  volume: number;
  /** 空字符串表示正常；'fail' 表示这一首放不出来 */
  error: '' | 'fail';
};

const VOLUME_KEY = 'luma.music.volume.v1';
const DEFAULT_VOLUME = 0.7;

const SERVER_STATE: MusicState = { tracks: [], index: 0, playing: false, time: 0, duration: 0, volume: DEFAULT_VOLUME, error: '' };
let state: MusicState = SERVER_STATE;
const listeners = new Set<() => void>();
let audio: HTMLAudioElement | null = null;
let loadPromise: Promise<void> | null = null;
/** 本地曲库和用户 RSS 订阅分开存，合并时按 src 去重 */
let baseTracks: MusicTrack[] = [];
let feedTracks: FeedTrack[] = [];
let feedRefresh: Promise<FeedFetchResult> | null = null;
/** 连续放不出来的曲目数：用来判断是单曲坏了，还是整张清单都不对 */
let failStreak = 0;
/** 音量只读一次盘，之后以内存值为准 */
let volumeLoaded = false;

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_VOLUME;
  return Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
}

function loadVolume(): void {
  if (volumeLoaded || typeof window === 'undefined') return;
  volumeLoaded = true;
  try {
    const raw = window.localStorage.getItem(VOLUME_KEY);
    if (raw === null) return;
    const next = clampVolume(Number(raw));
    // 走 commit 而不是直接改 state：播放器面板上的滑块要立刻显示真实音量
    if (next !== state.volume) commit({ volume: next });
  } catch {
    // 读不出来就用默认音量
  }
}

function commit(patch: Partial<MusicState>): void {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

/** 本地曲目在前，订阅曲目在后；同一个音频地址只留一条 */
function mergeTracks(): MusicTrack[] {
  const seen = new Set<string>();
  const merged: MusicTrack[] = [];
  for (const track of [...baseTracks, ...feedTracks]) {
    if (!track.src || seen.has(track.src)) continue;
    seen.add(track.src);
    merged.push(track);
  }
  return merged;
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
  loadVolume();
  const el = new Audio();
  el.preload = 'metadata';
  el.volume = state.volume;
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

/** 首次打开播放器时读清单：先出本地曲目，订阅曲目到了再补进去 */
export function loadTracks(): Promise<void> {
  if (loadPromise) return loadPromise;
  // 音量偏好跟着清单一起读，播放器还没造出来时面板也能显示对的刻度
  loadVolume();
  loadPromise = (async () => {
    try {
      const response = await fetch('/music/tracks.json');
      const data = response.ok ? await response.json() : null;
      baseTracks = normalizeTracks(data);
    } catch {
      baseTracks = [];
    }
    commit({ tracks: mergeTracks(), index: 0 });
    await refreshFeedTracks();
  })();
  return loadPromise;
}

/** 添加/移除订阅后重新合并歌单，失败原因交回 UI 显示 */
export function refreshFeedTracks(): Promise<FeedFetchResult> {
  if (feedRefresh) return feedRefresh;
  feedRefresh = (async () => {
    try {
      const result = await fetchFeedTracks();
      feedTracks = result.tracks;
      const merged = mergeTracks();
      commit({ tracks: merged, index: Math.min(state.index, Math.max(0, merged.length - 1)) });
      return result;
    } catch {
      const result: FeedFetchResult = { tracks: feedTracks, failures: [{ url: '', message: '读取订阅失败' }] };
      return result;
    } finally {
      feedRefresh = null;
    }
  })();
  return feedRefresh;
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
  sink?.attach(el);
  commit({ playing: true, error: '' });

  const ok = () => { failStreak = 0; };
  const fail = (retry: boolean) => {
    // 音频上下文还没被浏览器解锁时 play() 会被拒，隔一下再试一次；
    // 还不行才认输——「要按两次才响」多半就是第一次撞在这儿
    if (retry) {
      window.setTimeout(() => { void el.play().then(ok, () => commit({ playing: false, error: 'fail' })); }, 240);
      return;
    }
    commit({ playing: false, error: 'fail' });
  };
  // 先等 AudioContext 起来再放，否则元素在响、图还没通，听不到声音
  Promise.resolve(sink?.resume()).then(
    () => { void el.play().then(ok, () => fail(true)); },
    () => { void el.play().then(ok, () => fail(true)); },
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

/**
 * 音量：P-9 说「小点声」和播放器上拖滑块走的是同一条路。
 * 音频元素可能还没造出来（没放过歌），这时只记状态，等 ensureAudio 时套上去。
 */
export function setVolume(value: number): void {
  loadVolume();
  const next = clampVolume(value);
  if (audio) audio.volume = next;
  if (next === state.volume) return;
  commit({ volume: next });
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VOLUME_KEY, String(next));
  } catch {
    // 写不进去也不影响本次会话
  }
}

/** 在当前音量上加减一个增量，P-9 说「小一点」时用它，不用自己算绝对值 */
export function nudgeVolume(delta: number): number {
  loadVolume();
  setVolume(state.volume + (Number(delta) || 0));
  return state.volume;
}

export function getVolume(): number {
  loadVolume();
  return state.volume;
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

/** 音量：播放器面板的滑块用这个 */
export function useMusicVolume(): number {
  return useSyncExternalStore(
    subscribeMusic,
    () => state.volume,
    () => DEFAULT_VOLUME,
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
  baseTracks = [];
  feedTracks = [];
  failStreak = 0;
  // 音量是用户偏好，离开房间时留着；下次 ensureAudio 再从盘里读回来
  const volume = state.volume;
  volumeLoaded = false;
  state = { ...SERVER_STATE, volume };
  listeners.forEach((listener) => listener());
}
