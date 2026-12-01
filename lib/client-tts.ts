'use client';

/** 只用云端语音：Inworld TTS 流式优先，失败则静音，不再回退浏览器系统嗓音。 */

type Locale = 'zh' | 'en';
type SpeakItem = { text: string; locale: Locale };

const audioCache = new Map<string, string>();
let queue: SpeakItem[] = [];
let activeAudio: HTMLAudioElement | null = null;
let draining = false;
let generation = 0;
let speechAbort: AbortController | null = null;
let streamUnavailable = false;

/** 停掉当前所有播报，并清空未播的句子 */
export function stopSpeech(): void {
  generation += 1;
  queue = [];
  draining = false;
  speechAbort?.abort();
  speechAbort = null;
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio = null;
  }
}

async function cloudAudioUrl(text: string, locale: Locale): Promise<string | null> {
  const key = `${locale}:${text}`;
  const cached = audioCache.get(key);
  if (cached) return cached;
  try {
    const response = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, locale }),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { audio?: string };
    if (!data.audio) return null;
    const binary = atob(data.audio);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
    audioCache.set(key, url);
    return url;
  } catch {
    return null;
  }
}

function playUrl(url: string, gen: number): Promise<void> {
  return new Promise((resolve) => {
    if (gen !== generation) {
      resolve();
      return;
    }
    const audio = new Audio(url);
    audio.volume = 0.95;
    activeAudio = audio;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (activeAudio === audio) activeAudio = null;
      resolve();
    };
    audio.onended = finish;
    audio.onerror = finish;
    audio.play().catch(finish);
  });
}

/** Inworld Realtime：服务端把文字逐字复述，音频分片流式推回来；成功返回 true */
async function streamRealtimeSpeech(item: SpeakItem, gen: number): Promise<boolean> {
  if (streamUnavailable || !item.text) return false;
  const controller = new AbortController();
  speechAbort = controller;
  try {
    const response = await fetch('/api/tts/realtime', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: item.text, locale: item.locale }),
      signal: controller.signal,
    });
    if (response.status === 503) {
      streamUnavailable = true;
      return false;
    }
    if (!response.ok || !response.body) return false;

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const chunks: Uint8Array[] = [];
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        let data: { audio?: string; done?: boolean; error?: string };
        try {
          data = JSON.parse(line) as typeof data;
        } catch {
          continue;
        }
        if (data.audio) {
          const binary = atob(data.audio);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
          chunks.push(bytes);
        } else if (data.error) {
          return false;
        }
      }
    }
    if (!chunks.length || gen !== generation) return false;
    const total = chunks.reduce((sum, bytes) => sum + bytes.length, 0);
    const mp3 = new Uint8Array(total);
    let offset = 0;
    for (const bytes of chunks) {
      mp3.set(bytes, offset);
      offset += bytes.length;
    }
    const url = URL.createObjectURL(new Blob([mp3], { type: 'audio/mpeg' }));
    await playUrl(url, gen);
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  } finally {
    if (speechAbort === controller) speechAbort = null;
  }
}

async function playItem(item: SpeakItem, gen: number): Promise<void> {
  // 只用云端：Realtime 流式优先，其次一次性云端音频；都失败就保持静音
  if (await streamRealtimeSpeech(item, gen)) return;
  if (gen !== generation) return;
  const url = await cloudAudioUrl(item.text, item.locale);
  if (gen !== generation) return;
  if (url) await playUrl(url, gen);
}

async function drain(gen: number): Promise<void> {
  if (draining) return;
  draining = true;
  while (queue.length > 0 && gen === generation) {
    const item = queue.shift();
    if (item) await playItem(item, gen);
  }
  draining = false;
}

/** 把一句话排进播报队列；流式回复可以一收到完整句子就调用 */
export function speakText(text: string, locale: Locale): void {
  const value = String(text ?? '').trim();
  if (!value) return;
  const gen = generation;
  queue.push({ text: value, locale });
  void drain(gen);
}

/** 流式回复逐句播报，和 speakText 等价，名字更直白 */
export function queueSpeech(text: string, locale: Locale): void {
  speakText(text, locale);
}
