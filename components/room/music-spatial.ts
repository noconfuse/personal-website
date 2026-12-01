/**
 * 把音乐变成房间里的一个声源：声音从电脑的位置发出，随视角产生方位与远近。
 * 用 MediaElementSource 把 <audio> 接进 Web Audio，避免整首解码占内存。
 * import 时不触碰 window；服务端调用是安全 no-op。
 */

type Vec3 = { x: number; y: number; z: number };

/** 电脑在场景里的位置（与 build.ts 的显示器一致） */
const SOURCE: Vec3 = { x: 0, y: 1.07, z: -2.24 };

let ctx: AudioContext | null = null;
let panner: PannerNode | null = null;
let source: MediaElementAudioSourceNode | null = null;
let gain: GainNode | null = null;
let attached: HTMLAudioElement | null = null;

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (ctx) return ctx;
  const w = window as Window & { webkitAudioContext?: typeof AudioContext };
  const Ctor = typeof AudioContext !== 'undefined' ? AudioContext : w.webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
    panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 1.6;
    panner.maxDistance = 18;
    panner.rolloffFactor = 0.55;
    setPannerPosition(SOURCE);
    // 距离衰减会压掉约一半音量，这里补回来
    gain = ctx.createGain();
    gain.gain.value = 1.9;
    gain.connect(panner);
    panner.connect(ctx.destination);
  } catch {
    ctx = null;
    panner = null;
    gain = null;
    return null;
  }
  return ctx;
}

function setPannerPosition(pos: Vec3): void {
  if (!panner) return;
  if (panner.positionX) {
    panner.positionX.value = pos.x;
    panner.positionY.value = pos.y;
    panner.positionZ.value = pos.z;
  } else {
    panner.setPosition(pos.x, pos.y, pos.z);
  }
}

function setListener(position: Vec3, forward: Vec3, up: Vec3): void {
  if (!ctx) return;
  const l = ctx.listener;
  if (l.positionX) {
    l.positionX.value = position.x;
    l.positionY.value = position.y;
    l.positionZ.value = position.z;
    l.forwardX.value = forward.x;
    l.forwardY.value = forward.y;
    l.forwardZ.value = forward.z;
    l.upX.value = up.x;
    l.upY.value = up.y;
    l.upZ.value = up.z;
  } else {
    l.setPosition(position.x, position.y, position.z);
    l.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
  }
}

/** 把播放器元素接入空间音频；同一个元素重复调用是安全的 */
export function attachMusic(audio: HTMLAudioElement): boolean {
  const c = ensureContext();
  if (!c || !panner) return false;
  if (attached === audio && source) return true;
  try {
    if (source) source.disconnect();
    source = c.createMediaElementSource(audio);
    source.connect(gain ?? panner);
    attached = audio;
    if (c.state === 'suspended') void c.resume();
    return true;
  } catch {
    // 该元素可能已经被别的 context 接管，退回普通播放
    source = null;
    attached = null;
    return false;
  }
}

/** 播放器窗口关闭时断开链路，下次重新打开会重新接入 */
export function detachMusic(): void {
  try {
    source?.disconnect();
  } catch {
    // 已断开
  }
  source = null;
  attached = null;
}

/** 用户点播放时调用：解锁音频上下文（浏览器自动播放策略） */
export function resumeMusicContext(): void {
  const c = ensureContext();
  if (c && c.state === 'suspended') void c.resume();
}

/** 每帧（或隔几帧）跟随相机更新听者位置与朝向 */
export function updateMusicListener(position: Vec3, forward: Vec3, up: Vec3): void {
  if (!ctx) return;
  setListener(position, forward, up);
}

/** 是否已经建立空间音频链路，供调试与降级判断 */
export function isSpatialReady(): boolean {
  return Boolean(ctx && panner && source);
}
