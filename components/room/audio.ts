/**
 * 房间音效引擎：用 Web Audio API 纯代码实时合成，不加载任何音频文件、零依赖。
 * import 时不触碰 window / AudioContext，能力都在函数内部惰性获取，服务端调用任何方法都是安全 no-op。
 */
export type AudioEngine = {
  start(): void;
  suspend(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  hover(): void;
  open(): void;
  close(): void;
  radio(): void;
  tv(): void;
  unlock(): void;
  error(): void;
  dispose(): void;
};
const MASTER_LEVEL = 0.35;
export function createAudioEngine(): AudioEngine {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let humGain: GainNode | null = null;
  let started = false;
  let muted = false;
  let dripTimer = 0;
  let humTimer = 0;
  const ambientNodes: AudioNode[] = [];
  const ambientOscs: OscillatorNode[] = [];
  // 白噪声 buffer，自己生成并复用
  function getNoise(): AudioBuffer | null {
    if (!ctx) return null;
    if (noiseBuffer) return noiseBuffer;
    const len = Math.floor(ctx.sampleRate * 2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffer = buf;
    return buf;
  }
  // 带包络的振荡音，可选频率滑移
  function tone(type: OscillatorType, f0: number, f1: number, at: number, dur: number, peak: number, dest: AudioNode): void {
    if (!ctx) return;
    const osc = ctx.createOscillator(); osc.type = type; osc.frequency.setValueAtTime(f0, at);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), at + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g); g.connect(dest); osc.start(at); osc.stop(at + dur + 0.03);
    osc.onended = function () { osc.disconnect(); g.disconnect(); };
  }
  // 带滤波的噪声爆发
  function noiseBurst(at: number, dur: number, peak: number, type: BiquadFilterType, freq: number, q: number, dest: AudioNode): void {
    if (!ctx) return;
    const buf = getNoise(); if (!buf) return;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(peak, at); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f); f.connect(g); g.connect(dest); src.start(at); src.stop(at + dur + 0.03);
    src.onended = function () { src.disconnect(); f.disconnect(); g.disconnect(); };
  }
  // 极慢的 LFO，用来调制某个 AudioParam
  function modulate(param: AudioParam, rate: number, depth: number): void {
    if (!ctx) return;
    const osc = ctx.createOscillator(); osc.frequency.value = rate;
    const amp = ctx.createGain(); amp.gain.value = depth;
    osc.connect(amp); amp.connect(param); osc.start();
    ambientOscs.push(osc); ambientNodes.push(osc, amp);
  }
  // 稀疏滴水：正弦短音 + 短 delay 做出小屋混响
  function playDrip(): void {
    if (!ctx || !master || muted) return;
    const t = ctx.currentTime; const freq = 900 + Math.random() * 500;
    const osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.setValueAtTime(freq, t); osc.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.12);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    const delay = ctx.createDelay(0.5); delay.delayTime.value = 0.13;
    const fb = ctx.createGain(); fb.gain.value = 0.25; const wet = ctx.createGain(); wet.gain.value = 0.22;
    osc.connect(g); g.connect(master);
    g.connect(delay); delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(master);
    osc.start(t); osc.stop(t + 0.24);
    osc.onended = function () { osc.disconnect(); g.disconnect(); delay.disconnect(); fb.disconnect(); wet.disconnect(); };
  }
  function scheduleDrip(): void {
    if (!started) return;
    dripTimer = window.setTimeout(function () { dripTimer = 0; playDrip(); scheduleDrip(); }, 6000 + Math.random() * 12000);
  }
  // 灯丝嗡声偶尔自己抖一下音量
  function scheduleHumJitter(): void {
    if (!started) return;
    humTimer = window.setTimeout(function () {
      humTimer = 0;
      if (humGain && ctx) { const t = ctx.currentTime; humGain.gain.cancelScheduledValues(t); humGain.gain.setTargetAtTime(0.009 + Math.random() * 0.009, t, 0.5); }
      scheduleHumJitter();
    }, 1000 + Math.random() * 2500);
  }
  function buildAmbience(): void {
    if (!ctx || !master) return;
    const buf = getNoise(); if (!buf) return;
    const c = ctx; const m = master;
    // 闷闷的海面/房间低频隆隆：噪声 → lowpass(120) → 很慢的 LFO
    const rumble = c.createBufferSource(); rumble.buffer = buf; rumble.loop = true;
    const rlp = c.createBiquadFilter(); rlp.type = 'lowpass'; rlp.frequency.value = 120; rlp.Q.value = 0.6;
    const rg = c.createGain(); rg.gain.value = 0.26;
    rumble.connect(rlp); rlp.connect(rg); rg.connect(m); rumble.start();
    modulate(rg.gain, 0.05, 0.12); ambientNodes.push(rumble, rlp, rg);
    // 远处的风/雾气：噪声 → bandpass(500, Q≈0.7) → 很慢的 LFO
    const wind = c.createBufferSource(); wind.buffer = buf; wind.loop = true;
    const wbp = c.createBiquadFilter(); wbp.type = 'bandpass'; wbp.frequency.value = 500; wbp.Q.value = 0.7;
    const wg = c.createGain(); wg.gain.value = 0.035;
    wind.connect(wbp); wbp.connect(wg); wg.connect(m); wind.start();
    modulate(wg.gain, 0.03, 0.025); ambientNodes.push(wind, wbp, wg);
    // 很轻的灯丝嗡声（100Hz）
    const hum = c.createOscillator(); hum.type = 'sine'; hum.frequency.value = 100;
    humGain = c.createGain(); humGain.gain.value = 0.012;
    hum.connect(humGain); humGain.connect(m); hum.start();
    ambientNodes.push(hum, humGain); ambientOscs.push(hum);
    scheduleDrip(); scheduleHumJitter();
  }
  function start(): void {
    if (started) {
      if (ctx && ctx.state === 'suspended') { void ctx.resume(); if (!dripTimer) scheduleDrip(); }
      return;
    }
    if (typeof window === 'undefined') return;
    const w = window as Window & { webkitAudioContext?: typeof AudioContext };
    const Ctor: typeof AudioContext | undefined = typeof AudioContext !== 'undefined' ? AudioContext : w.webkitAudioContext;
    if (!Ctor) return;
    ctx = new Ctor();
    master = ctx.createGain(); master.gain.value = muted ? 0 : MASTER_LEVEL; master.connect(ctx.destination);
    started = true;
    buildAmbience();
    if (ctx.state === 'suspended') void ctx.resume();
  }
  function suspend(): void {
    if (dripTimer) { window.clearTimeout(dripTimer); dripTimer = 0; }
    if (ctx && ctx.state === 'running') void ctx.suspend();
  }
  function setMuted(next: boolean): void {
    muted = next;
    if (ctx && master) {
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t); master.gain.setTargetAtTime(muted ? 0 : MASTER_LEVEL, t, 0.04);
    }
  }
  function isMuted(): boolean { return muted; }
  // 悬停：极轻的高频短响
  function hover(): void {
    if (!ctx || !master || !started || muted) return;
    tone('sine', 2600, 2200, ctx.currentTime, 0.05, 0.03, master);
  }
  // 打开面板：机械轻响
  function open(): void {
    if (!ctx || !master || !started || muted) return;
    const t = ctx.currentTime;
    noiseBurst(t, 0.05, 0.12, 'bandpass', 1800, 1.2, master);
    tone('triangle', 430, 300, t, 0.13, 0.08, master);
  }
  // 关闭面板：更轻的一声
  function close(): void {
    if (!ctx || !master || !started || muted) return;
    const t = ctx.currentTime;
    noiseBurst(t, 0.035, 0.06, 'bandpass', 1300, 1.0, master);
    tone('triangle', 300, 240, t, 0.1, 0.05, master);
  }
  // 收音机：静电噪声 → 频段漂移扫频 → 收尾残留电流嗡声
  function radio(): void {
    if (!ctx || !master || !started || muted) return;
    const t = ctx.currentTime;
    noiseBurst(t, 0.35, 0.16, 'highpass', 1200, 0.7, master);
    const buf = getNoise();
    if (buf) {
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 3;
      bp.frequency.setValueAtTime(400, t + 0.28); bp.frequency.exponentialRampToValueAtTime(3200, t + 1.05); bp.frequency.exponentialRampToValueAtTime(900, t + 1.5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + 0.28); g.gain.exponentialRampToValueAtTime(0.13, t + 0.45); g.gain.setValueAtTime(0.13, t + 1.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.55);
      src.connect(bp); bp.connect(g); g.connect(master); src.start(t + 0.28); src.stop(t + 1.6);
      src.onended = function () { src.disconnect(); bp.disconnect(); g.disconnect(); };
    }
    tone('sine', 120, 116, t + 1.5, 0.8, 0.05, master);
  }
  // 电视通电：短促脆的静电爆响 + CRT 高频啸叫（很快衰减）
  function tv(): void {
    if (!ctx || !master || !started || muted) return;
    const t = ctx.currentTime;
    noiseBurst(t, 0.08, 0.2, 'highpass', 900, 0.6, master);
    tone('sawtooth', 6000, 3200, t, 0.9, 0.045, master);
    tone('sine', 72, 48, t, 0.35, 0.09, master);
  }
  // 铁皮箱开锁：两个温暖的低音（纯五度），有解开的满足感
  function unlock(): void {
    if (!ctx || !master || !started || muted) return;
    const t = ctx.currentTime;
    tone('sine', 196, 196, t, 0.5, 0.16, master);
    tone('sine', 294, 294, t + 0.09, 0.55, 0.13, master);
    tone('triangle', 98, 98, t, 0.6, 0.07, master);
  }
  // 密码错误：沉闷短促的低频撞击
  function error(): void {
    if (!ctx || !master || !started || muted) return;
    const t = ctx.currentTime;
    tone('sine', 110, 52, t, 0.22, 0.2, master);
    noiseBurst(t, 0.12, 0.11, 'lowpass', 300, 0.8, master);
  }
  function dispose(): void {
    if (dripTimer) { window.clearTimeout(dripTimer); dripTimer = 0; }
    if (humTimer) { window.clearTimeout(humTimer); humTimer = 0; }
    for (let i = 0; i < ambientOscs.length; i++) ambientOscs[i].stop();
    for (let i = 0; i < ambientNodes.length; i++) ambientNodes[i].disconnect();
    ambientOscs.length = 0; ambientNodes.length = 0; humGain = null;
    if (ctx) { const c = ctx; ctx = null; master = null; noiseBuffer = null; started = false; void c.close(); }
  }
  return { start, suspend, setMuted, isMuted, hover, open, close, radio, tv, unlock, error, dispose };
}
