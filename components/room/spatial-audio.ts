/**
 * 房间里唯一的那个声源。
 *
 * 音乐不是「页面上的一个 audio 标签」，而是场景里电脑那个位置发出的声音：
 *   MediaElementSource(播放器的 <audio>)
 *     → PositionalAudio（挂在电脑 group 上，有坐标、有距离衰减、有方位）
 *     → AudioListener（挂在相机上，跟着人头转）
 *     → destination
 *
 * 监听器与声源都放在模块层，只建一次：
 * 场景重建（语言切换、尺寸变化）时把它们挪到新的相机 / 电脑上，
 * 音频图不断开，音乐就不会断。
 */
import * as THREE from 'three';

/** 声源在电脑 group 里的本地坐标：显示器正面偏下一点，像扬声器就在那儿 */
const SOURCE_OFFSET = new THREE.Vector3(0, 1.03, -2);

let listener: THREE.AudioListener | null = null;
let source: THREE.PositionalAudio | null = null;
/** 已经接过音源的元素：createMediaElementSource 对同一个元素只能调一次 */
let boundElement: HTMLAudioElement | null = null;
/** HUD 上的喇叭开关：监听器还没建好时先记着，建好了再套上去 */
let muted = false;

function ensureListener(): THREE.AudioListener {
  if (!listener) {
    listener = new THREE.AudioListener();
    listener.getInput().gain.value = muted ? 0 : 1;
  }
  return listener;
}

function ensureSource(anchor: THREE.Object3D): THREE.PositionalAudio {
  const target = ensureListener();
  if (!source) {
    source = new THREE.PositionalAudio(target);
    // 反比衰减：坐在屋里听，音量接近满格，但方位是真的——转头声场会跟着偏
    source.setDistanceModel('inverse');
    source.setRefDistance(3.2);
    source.setRolloffFactor(0.35);
    source.setMaxDistance(14);
    source.position.copy(SOURCE_OFFSET);
  }
  // 场景重建后电脑 group 是新的，把声源挪过去
  if (source.parent !== anchor) anchor.add(source);
  return source;
}

/** 把监听器挂到相机上：人转头，声场跟着转 */
export function attachListener(camera: THREE.Object3D): void {
  const target = ensureListener();
  if (target.parent !== camera) camera.add(target);
}

/** 把播放器的音频元素接成电脑位置的声源 */
export function bindMusicSource(element: HTMLAudioElement, anchor: THREE.Object3D): boolean {
  const audioSource = ensureSource(anchor);
  if (boundElement === element) return true;
  if (audioSource.source) return true;
  try {
    audioSource.setMediaElementSource(element);
    boundElement = element;
    return true;
  } catch {
    // 元素已经被别的上下文占用过，这一轮就别硬接
    return false;
  }
}

/**
 * 浏览器要求用户手势之后才允许出声。
 * 返回 Promise：播放器要等上下文真的跑起来再 play()，否则第一声是哑的。
 */
export function resumeAudio(): Promise<void> {
  if (!listener) return Promise.resolve();
  const ctx = listener.context;
  if (ctx.state === 'suspended') return ctx.resume().then(() => undefined, () => undefined);
  if (ctx.state === 'interrupted') return ctx.resume().then(() => undefined, () => undefined);
  return Promise.resolve();
}

/** 整体静音 / 取消静音：连环境音一起关，用于 HUD 的喇叭按钮 */
export function setAudioMuted(next: boolean): void {
  muted = next;
  if (!listener) return;
  listener.getInput().gain.value = next ? 0 : 1;
}

/** 离开房间：断开音频图，避免播放器元素被留在图里 */
export function disposeSpatialAudio(): void {
  if (source) {
    try {
      source.disconnect();
    } catch {
      /* 已经断开了 */
    }
    source.parent?.remove(source);
    source = null;
  }
  boundElement = null;
  if (listener) {
    listener.parent?.remove(listener);
    listener = null;
  }
}
