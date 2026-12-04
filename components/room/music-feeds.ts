'use client';

/**
 * 用户自己的 RSS 订阅：只存在这台机器的 localStorage 里。
 * 站点服务端代抓一次 feed，把解析好的音频直链交给播放器；不保存用户的曲库。
 */
import { useSyncExternalStore } from 'react';

export type FeedSubscription = { url: string; title?: string };
export type FeedTrack = { src: string; title: string; artist?: string; feed?: string };
export type FeedFetchResult = { tracks: FeedTrack[]; failures: { url: string; message: string }[] };

const KEY = 'luma.music.feeds.v1';
const MAX_TOTAL_TRACKS = 500;
const SERVER_STATE: FeedSubscription[] = [];

let feeds: FeedSubscription[] = SERVER_STATE;
let loaded = false;
const listeners = new Set<() => void>();

function commit(next: FeedSubscription[]): void {
  feeds = next;
  listeners.forEach((listener) => listener());
}

function persist(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(feeds));
  } catch {
    // 私密模式写不进去也不影响本次会话
  }
}

function load(): void {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    const clean = parsed
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item) => ({
        url: typeof item.url === 'string' ? item.url.trim() : '',
        title: typeof item.title === 'string' ? item.title : undefined,
      }))
      .filter((item) => /^https?:\/\//i.test(item.url));
    if (clean.length) commit(clean);
  } catch {
    // 存档坏了就当没有订阅
  }
}

export function getFeeds(): FeedSubscription[] {
  load();
  return feeds;
}

export function subscribeFeeds(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useFeeds(): FeedSubscription[] {
  return useSyncExternalStore(subscribeFeeds, getFeeds, () => SERVER_STATE);
}

export function addFeed(input: string): FeedSubscription {
  load();
  const url = input.trim();
  if (!/^https?:\/\//i.test(url)) throw new Error('只支持 http / https 地址');
  if (feeds.some((feed) => feed.url === url)) throw new Error('这个订阅已经加过了');
  const next = [...feeds, { url }];
  commit(next);
  persist();
  return next[next.length - 1];
}

export function removeFeed(url: string): void {
  load();
  commit(feeds.filter((feed) => feed.url !== url));
  persist();
}

function renameFeed(url: string, title: string): void {
  if (!title || feeds.some((feed) => feed.url === url && feed.title === title)) return;
  commit(feeds.map((feed) => (feed.url === url ? { ...feed, title } : feed)));
  persist();
}

/** 逐个订阅抓取，单个失败不影响其它订阅；返回失败原因给 UI 显示 */
export async function fetchFeedTracks(): Promise<FeedFetchResult> {
  const list = getFeeds();
  if (!list.length) return { tracks: [], failures: [] };

  const settled = await Promise.allSettled(list.map(async (feed) => {
    const response = await fetch('/api/music/feed', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: feed.url }),
    });
    const data: unknown = response.ok ? await response.json() : null;
    if (!response.ok || !data || typeof data !== 'object') {
      const error = data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : '读取失败';
      throw new Error(error);
    }
    const payload = data as { title?: unknown; tracks?: unknown };
    const title = typeof payload.title === 'string' ? payload.title : '';
    if (title) renameFeed(feed.url, title);
    const raw = Array.isArray(payload.tracks) ? payload.tracks : [];
    return raw
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item) => ({
        src: typeof item.src === 'string' ? item.src : '',
        title: typeof item.title === 'string' ? item.title : '',
        artist: typeof item.artist === 'string' ? item.artist : undefined,
        feed: title || feed.title || undefined,
      }))
      .filter((item) => /^https?:\/\//i.test(item.src) && Boolean(item.title));
  }));

  const tracks: FeedTrack[] = [];
  const failures: FeedFetchResult['failures'] = [];
  const seen = new Set<string>();
  settled.forEach((result, index) => {
    if (result.status === 'rejected') {
      failures.push({
        url: list[index].url,
        message: result.reason instanceof Error ? result.reason.message : '读取失败',
      });
      return;
    }
    for (const track of result.value) {
      if (seen.has(track.src) || tracks.length >= MAX_TOTAL_TRACKS) continue;
      seen.add(track.src);
      tracks.push(track);
    }
  });
  return { tracks, failures };
}
