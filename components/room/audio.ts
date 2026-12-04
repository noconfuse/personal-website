/**
 * 房间音效引擎：用 Web Audio API 实时合成；收音机语音读取预生成的 mp3，失败自动退回纯噪声。
 * import 时不触碰 window / AudioContext，能力都在函数内部惰性获取，服务端调用任何方法都是安全 no-op。
 */
export type RadioStation = 0 | 1 | 2; // 0=87.3 旧广播 / 1=104.7 递归信号 / 2=121.5 空台
export type AudioEngine = {
  start(): void;
  suspend(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  hover(): void;
  open(): void;
  close(): void;
  radio(station?: RadioStation, locale?: 'zh' | 'en'): void;
  radioOff(): void;
  /** 拨掉收音机自己的开关：沙沙和台声全停，只剩那个不该还在的声音 */
  powerOff(): void;
  tv(): void;
  unlock(): void;
  boxOpen(): void;
  /** 配电箱总闸：脱扣跳下来，或者被人推上去 */
  breaker(): void;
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
  // 收音机：当前频段、该频段的常驻节点、语音定时器、换台时的淡出计时器
  let radioStation: RadioStation | null = null;
  let radioNodes: AudioNode[] = [];
  // AudioBufferSourceNode 与 OscillatorNode 都有 stop()，统一按最小接口收集
  type Stoppable = { stop(): void };
  let radioStoppables: Stoppable[] = [];
  let radioTimers: number[] = [];
  let radioGain: GainNode | null = null;
  // 收音机关掉之后，那个声音还留着：它得有自己的通道，不能挂在收音机的音量上
  let afterglowOn = false;
  let afterglowTimer = 0;
  let afterglowNodes: AudioNode[] = [];
  let afterglowStoppables: Stoppable[] = [];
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
  // ---- 收音机：三个频段，换台时淡出旧的、淡入新的 ----
  function clearRadio(): void {
    for (const timer of radioTimers) window.clearTimeout(timer);
    radioTimers = [];
    for (const node of radioStoppables) { try { node.stop(); } catch { /* 已停止 */ } }
    radioStoppables = [];
    for (const node of radioNodes) { try { node.disconnect(); } catch { /* 已断开 */ } }
    radioNodes = [];
    radioGain = null;
  }
  function radioOff(): void {
    clearAfterglow();
    if (!ctx || radioStation === null) return;
    clearRadio();
    radioStation = null;
  }
  // 关机之后残留的那个声音：它不挂在收音机的通道上，也不受开关影响
  function clearAfterglow(): void {
    afterglowOn = false;
    if (afterglowTimer) { window.clearTimeout(afterglowTimer); afterglowTimer = 0; }
    for (const node of afterglowStoppables) { try { node.stop(); } catch { /* 已停止 */ } }
    afterglowStoppables = [];
    for (const node of afterglowNodes) { try { node.disconnect(); } catch { /* 已断开 */ } }
    afterglowNodes = [];
  }
  function playAfterglow(): void {
    if (!ctx || !master || !afterglowOn || muted) return;
    const c = ctx; const m = master;
    fetch('/audio/radio/still-robot.wav')
      .then(function (r) { return r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))); })
      .then(function (raw) { return c.decodeAudioData(raw); })
      .then(function (buf) {
        if (!ctx || !afterglowOn) return;
        const src = c.createBufferSource(); src.buffer = buf;
        const g = c.createGain(); const t = c.currentTime; const dur = buf.duration;
        // 比开着的时候更轻：机器已经关了，它却还在更远的地方说同样的三个字
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.42, t + 0.7);
        g.gain.setValueAtTime(0.42, t + Math.max(0.7, dur - 0.4));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.45);
        src.connect(g); g.connect(m);
        src.start(t); src.stop(t + dur + 0.5);
        afterglowNodes.push(src, g); afterglowStoppables.push(src);
        src.onended = function () { src.disconnect(); g.disconnect(); };
      })
      .catch(function () { /* 加载失败：什么都不剩，也不阻塞 */ });
    afterglowTimer = window.setTimeout(playAfterglow, 9000 + Math.random() * 6000);
  }
  function powerOff(): void {
    if (!ctx || !master || !started || muted) return;
    clearRadio();
    radioStation = null;
    // 老开关拨回去：塑料拨片弹回，接点断开
    const t = ctx.currentTime;
    noiseBurst(t, 0.04, 0.18, 'bandpass', 2600, 1.8, master);
    tone('triangle', 520, 260, t, 0.07, 0.09, master);
    // 屋里安静下来，然后那三个字从别的地方回来
    afterglowOn = true;
    afterglowTimer = window.setTimeout(playAfterglow, 1500);
  }
  // 87.3：新闻联播腔的「别喝海水」，从噪声里浮出来一次，之后偶尔再飘出
  function playRadioVoice(locale: 'zh' | 'en'): void {
    if (!ctx || !radioGain || muted) return;
    const url = locale === 'en' ? '/audio/radio/do-not-drink-en.mp3' : '/audio/radio/do-not-drink-zh.mp3';
    const c = ctx; const dest = radioGain;
    fetch(url).then(function (r) { return r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))); })
      .then(function (raw) { return c.decodeAudioData(raw); })
      .then(function (buf) {
        if (!ctx || radioStation !== 0) return; // 已换台/关面板，丢弃过期结果
        const src = c.createBufferSource(); src.buffer = buf;
        const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1300; bp.Q.value = 0.7;
        const g = c.createGain(); const t = c.currentTime; const dur = buf.duration;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.9, t + 0.45);
        g.gain.setValueAtTime(0.9, t + Math.max(0.6, dur - 0.4));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.25);
        src.connect(bp); bp.connect(g); g.connect(dest);
        src.start(t); src.stop(t + dur + 0.3);
        radioNodes.push(src, bp, g);
        src.onended = function () { src.disconnect(); bp.disconnect(); g.disconnect(); };
      })
      .catch(function () { /* 语音文件加载失败：只剩沙沙，不阻塞 */ });
    // 十几秒后再飘一次，营造"守着听才抓得到"
    radioTimers.push(window.setTimeout(function () {
      if (radioStation === 0) playRadioVoice(locale);
    }, 16000 + Math.random() * 8000));
  }
  // 104.7：轻声电子机器人说「还在。还在。还在。」——共振峰合成，纯电子声源，贴着机器人听的小音量
  function playRecursionVoice(): void {
    if (!ctx || !radioGain || muted) return;
    const url = '/audio/radio/still-robot.wav';
    const c = ctx; const dest = radioGain;
    fetch(url).then(function (r) { return r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))); })
      .then(function (raw) { return c.decodeAudioData(raw); })
      .then(function (buf) {
        if (!ctx || radioStation !== 1) return; // 已换台/关面板，丢弃过期结果
        const src = c.createBufferSource(); src.buffer = buf;
        const g = c.createGain(); const t = c.currentTime; const dur = buf.duration;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(1, t + 0.3);
        g.gain.setValueAtTime(1, t + Math.max(0.4, dur - 0.3));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.25);
        src.connect(g); g.connect(dest);
        src.start(t); src.stop(t + dur + 0.3);
        radioNodes.push(src, g); radioStoppables.push(src);
        src.onended = function () { src.disconnect(); g.disconnect(); };
      })
      .catch(function () { /* 语音文件加载失败：静默，不阻塞 */ });
    // 不给自己留空隙：一句话刚落下就又从头来一遍，像是那个进程从没停下过
    radioTimers.push(window.setTimeout(function () {
      if (radioStation === 1) playRecursionVoice();
    }, 4000 + Math.random() * 1500));
  }
  function radio(station: RadioStation = 0, locale: 'zh' | 'en' = 'zh'): void {
    clearAfterglow();
    if (!ctx || !master || !started || muted) return;
    const switching = radioStation !== station;
    if (switching) clearRadio();
    radioStation = station;
    const t = ctx.currentTime;
    radioGain = ctx.createGain();
    radioGain.gain.setValueAtTime(switching ? 0.0001 : 1, t);
    radioGain.gain.linearRampToValueAtTime(1, t + 0.35);
    radioGain.connect(master);
    radioNodes.push(radioGain);
    // 底噪：87.3 / 121.5 有沙沙；104.7 是贴着机器人听的轻声，不加底噪
    if (station !== 1) {
      const buf = getNoise();
      if (buf) {
        const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
        bp.frequency.value = 1100; bp.Q.value = 0.7;
        const g = ctx.createGain(); g.gain.value = 0.06;
        src.connect(bp); bp.connect(g); g.connect(radioGain); src.start(t);
        radioNodes.push(src, bp, g); radioStoppables.push(src);
      }
    }
    // 换台时的调谐扫频
    if (switching) {
      noiseBurst(t, 0.3, 0.14, 'highpass', 1200, 0.7, radioGain);
      tone('sine', 300, 900, t, 0.25, 0.04, radioGain);
    }
    if (station === 0) {
      radioTimers.push(window.setTimeout(function () {
        if (radioStation === 0) playRadioVoice(locale);
      }, 1200));
    } else if (station === 1) {
      radioTimers.push(window.setTimeout(function () {
        if (radioStation === 1) playRecursionVoice();
      }, 700));
    }
    // 121.5 只有噪声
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
  // 箱盖真的打开：锁扣弹开、铰链涩响、盖子磕到桌沿
  function boxOpen(): void {
    if (!ctx || !master || !started || muted) return;
    const t = ctx.currentTime;
    // 锁扣
    noiseBurst(t, 0.035, 0.16, 'bandpass', 3200, 2.4, master);
    tone('sine', 1180, 760, t, 0.05, 0.07, master);
    // 铰链：两条略微失谐的锯齿，涩
    tone('sawtooth', 168, 104, t + 0.12, 0.46, 0.05, master);
    tone('sawtooth', 171, 99, t + 0.16, 0.4, 0.035, master);
    noiseBurst(t + 0.1, 0.42, 0.05, 'bandpass', 900, 1.6, master);
    // 盖子落定
    tone('sine', 70, 44, t + 0.54, 0.34, 0.1, master);
    noiseBurst(t + 0.54, 0.12, 0.06, 'lowpass', 240, 0.8, master);
  }
  // 总闸：脱扣是干硬的一声「咔」，后面拖着一点电流塌下去的低频
  function breaker(): void {
    if (!ctx || !master || !started || muted) return;
    const t = ctx.currentTime;
    noiseBurst(t, 0.028, 0.2, 'bandpass', 2700, 2.2, master);
    tone('square', 148, 58, t, 0.14, 0.075, master);
    noiseBurst(t + 0.02, 0.22, 0.07, 'lowpass', 360, 0.8, master);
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
    clearRadio(); clearAfterglow(); radioStation = null;
    for (let i = 0; i < ambientOscs.length; i++) ambientOscs[i].stop();
    for (let i = 0; i < ambientNodes.length; i++) ambientNodes[i].disconnect();
    ambientOscs.length = 0; ambientNodes.length = 0; humGain = null;
    if (ctx) { const c = ctx; ctx = null; master = null; noiseBuffer = null; started = false; void c.close(); }
  }
  return { start, suspend, setMuted, isMuted, hover, open, close, radio, radioOff, powerOff, tv, unlock, boxOpen, breaker, error, dispose };
}
