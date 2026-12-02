/**
 * 房间里的所有贴图都是运行时用 Canvas 画出来的：
 * 墙面、地面、天花板、电脑屏幕、海报、报纸、种植清单、机器人铭牌……
 * 不引入任何图片资源，也不增加构建体积。
 */
import type { RoomCopy } from './copy';
import { getRoomDate } from './room-date';

export type MonitorProject = { title: string; year: string };

export type RoomCanvases = {
  wall: HTMLCanvasElement;
  /** 墙面的凹凸图（灰度，交给 bumpMap 用） */
  wallBump: HTMLCanvasElement;
  floodMarks: HTMLCanvasElement;
  workBadge: HTMLCanvasElement;
  rationCards: HTMLCanvasElement;
  floor: HTMLCanvasElement;
  floorBump: HTMLCanvasElement;
  ceil: HTMLCanvasElement;
  wood: HTMLCanvasElement;
  woodBump: HTMLCanvasElement;
  monitor: HTMLCanvasElement;
  posterNotice: HTMLCanvasElement;
  posterAd: HTMLCanvasElement;
  newspaper: HTMLCanvasElement;
  farm: HTMLCanvasElement;
  robotPlate: HTMLCanvasElement;
  radio: HTMLCanvasElement;
  doorNotice: HTMLCanvasElement;
  window: HTMLCanvasElement;
  calendar: HTMLCanvasElement;
  diary: HTMLCanvasElement;
  boxTag: HTMLCanvasElement;
  /** 天窗外面：3088 年的天与海 */
  sky: HTMLCanvasElement;
};

export type CanvasInput = { copy: RoomCopy; projects: MonitorProject[]; brand: string; email: string; maker: string };

/* ---------- 基础工具 ---------- */

function surface(w: number, h: number): { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('无法创建 2D 画布上下文');
  return { canvas, g };
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp255(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : n;
}

/** 逐像素噪点，让平面不至于太"干净" */
function grain(g: CanvasRenderingContext2D, w: number, h: number, amount: number, seed: number) {
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  const rand = rng(seed);
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * amount;
    d[i] = clamp255(d[i] + n);
    d[i + 1] = clamp255(d[i + 1] + n);
    d[i + 2] = clamp255(d[i + 2] + n);
  }
  g.putImageData(img, 0, 0);
}

function cssVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const value = getComputedStyle(document.body).getPropertyValue(name).trim();
  return value || fallback;
}

function serif(weight: number, size: number): string {
  return `${weight} ${size}px ${cssVar('--serif', 'Georgia, serif')}`;
}

function mono(weight: number, size: number): string {
  const family = cssVar('--font-mono', 'monospace').replace(/"/g, '');
  return `${weight} ${size}px "${family}", monospace`;
}

function wrapText(g: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  const push = () => {
    if (line) lines.push(line);
    line = '';
  };
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (g.measureText(test).width <= maxWidth) {
      line = test;
      continue;
    }
    push();
    if (g.measureText(word).width <= maxWidth) {
      line = word;
      continue;
    }
    let chunk = '';
    for (const ch of Array.from(word)) {
      if (chunk && g.measureText(chunk + ch).width > maxWidth) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    line = chunk;
  }
  push();
  return lines;
}

/* ---------- 房间结构 ---------- */

function wallCanvas(): HTMLCanvasElement {
  const { canvas, g } = surface(512, 512);
  // 老墙：一层层刷过、又一层层剥落的灰泥
  g.fillStyle = '#3a352c';
  g.fillRect(0, 0, 512, 512);

  const rand = rng(2027);
  // 大块的斑驳：刷过漆的地方发暗，掉了漆的地方露出底灰
  for (let i = 0; i < 46; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const rx = 24 + rand() * 110;
    const ry = 20 + rand() * 90;
    g.fillStyle = rand() > 0.45
      ? `rgba(96,88,72,${0.05 + rand() * 0.16})`
      : `rgba(20,18,14,${0.05 + rand() * 0.18})`;
    g.beginPath();
    g.ellipse(x, y, rx, ry, rand() * 3.14, 0, Math.PI * 2);
    g.fill();
  }
  // 翘起来的墙皮：块块边缘留一道亮线
  for (let i = 0; i < 26; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 10 + rand() * 34;
    g.beginPath();
    g.moveTo(x, y);
    for (let s = 0; s < 8; s++) {
      const a = (s / 8) * Math.PI * 2;
      const rr = r * (0.5 + rand() * 0.9);
      g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.closePath();
    g.fillStyle = `rgba(28,25,19,${0.12 + rand() * 0.2})`;
    g.fill();
    g.strokeStyle = `rgba(152,142,120,${0.05 + rand() * 0.12})`;
    g.lineWidth = 0.8;
    g.stroke();
  }
  // 裂缝，从上往下爬
  g.strokeStyle = 'rgba(12,11,9,0.5)';
  for (let i = 0; i < 7; i++) {
    let x = rand() * 512;
    let y = rand() * 512;
    g.lineWidth = 0.6 + rand() * 1.1;
    g.beginPath();
    g.moveTo(x, y);
    for (let s = 0; s < 22; s++) {
      x += (rand() - 0.5) * 26;
      y += (rand() - 0.25) * 20;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  // 从地面返上来的潮气
  const damp = g.createLinearGradient(0, 512, 0, 230);
  damp.addColorStop(0, 'rgba(24,20,14,0.7)');
  damp.addColorStop(0.5, 'rgba(28,24,17,0.3)');
  damp.addColorStop(1, 'rgba(28,24,17,0)');
  g.fillStyle = damp;
  g.fillRect(0, 230, 512, 282);

  // 一道道潮线：水位每次停得更高，盐和霉就留在墙上
  const tideYs = [438, 372, 308, 246, 182];
  tideYs.forEach((y, i) => {
    g.fillStyle = `rgba(22,29,24,${0.16 + i * 0.025})`;
    g.fillRect(0, y, 512, 4 + i);
    g.strokeStyle = `rgba(137,148,116,${0.1 + i * 0.02})`;
    g.lineWidth = 1.2;
    g.beginPath();
    for (let x = 0; x <= 512; x += 8) {
      const yy = y + Math.sin(x * 0.035 + i * 2) * 3 + Math.sin(x * 0.011) * 5;
      if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy);
    }
    g.stroke();
  });
  // 霉斑，越靠下越密
  for (let i = 0; i < 34; i++) {
    const x = rand() * 512;
    const y = 210 + rand() * 302;
    const r = 8 + rand() * 30;
    g.fillStyle = `rgba(43,61,42,${0.05 + rand() * 0.14})`;
    g.beginPath();
    g.ellipse(x, y, r, r * (0.4 + rand() * 0.8), rand() * 3.14, 0, Math.PI * 2);
    g.fill();
  }
  // 钉孔和撕掉纸片后留下的浅色方块
  for (let i = 0; i < 9; i++) {
    const x = 60 + rand() * 392;
    const y = 70 + rand() * 260;
    const w = 24 + rand() * 44;
    const h = 16 + rand() * 32;
    g.fillStyle = `rgba(158,148,124,${0.04 + rand() * 0.06})`;
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(18,16,12,0.5)';
    g.beginPath();
    g.arc(x + w / 2, y - 3, 1.8, 0, Math.PI * 2);
    g.fill();
  }
  grain(g, 512, 512, 18, 91);
  return canvas;
}

function floorCanvas(): HTMLCanvasElement {
  const { canvas, g } = surface(512, 512);
  // 铺了几十年的石板地：一格一块，缝里全是灰
  g.fillStyle = '#2a2723';
  g.fillRect(0, 0, 512, 512);
  const rand = rng(515);
  const CELL = 128;
  // 每块石板深浅不一
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 4; gx++) {
      const v = (rand() - 0.5) * 22;
      g.fillStyle = `rgba(${(58 + v) | 0},${(53 + v) | 0},${(46 + v) | 0},0.85)`;
      g.fillRect(gx * CELL + 2, gy * CELL + 2, CELL - 4, CELL - 4);
    }
  }
  // 石头上的磨痕与坑洼
  for (let i = 0; i < 90; i++) {
    g.fillStyle = rand() > 0.5 ? `rgba(150,142,124,${rand() * 0.07})` : `rgba(12,11,9,${rand() * 0.1})`;
    g.beginPath();
    g.ellipse(rand() * 512, rand() * 512, 6 + rand() * 46, 5 + rand() * 30, rand() * 3.14, 0, Math.PI * 2);
    g.fill();
  }
  // 砖缝：横竖各四条，压得比石板深
  g.strokeStyle = 'rgba(10,9,7,0.8)';
  g.lineWidth = 2;
  for (let i = 0; i <= 4; i++) {
    const p = i * CELL;
    g.beginPath();
    g.moveTo(p, 0);
    g.lineTo(p, 512);
    g.moveTo(0, p);
    g.lineTo(512, p);
    g.stroke();
  }
  // 缝里蹭出来的黑
  for (let i = 0; i < 3; i++) {
    const cx = rand() * 512;
    const cy = rand() * 512;
    const r = 60 + rand() * 100;
    const stain = g.createRadialGradient(cx, cy, 2, cx, cy, r);
    stain.addColorStop(0, 'rgba(14,12,9,0.34)');
    stain.addColorStop(1, 'rgba(14,12,9,0)');
    g.fillStyle = stain;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fill();
  }
  // 扫不干净的碎屑
  for (let i = 0; i < 140; i++) {
    g.fillStyle = `rgba(${(120 + rand() * 60) | 0},${(112 + rand() * 55) | 0},${(96 + rand() * 45) | 0},${rand() * 0.34})`;
    g.fillRect(rand() * 512, rand() * 512, 1 + rand() * 2, 1 + rand() * 2);
  }
  grain(g, 512, 512, 16, 77);
  return canvas;
}

function ceilCanvas(): HTMLCanvasElement {
  const { canvas, g } = surface(512, 512);
  g.fillStyle = '#26231e';
  g.fillRect(0, 0, 512, 512);
  const rand = rng(616);
  // 顶上熏出来的烟色与霉斑
  for (let i = 0; i < 54; i++) {
    g.fillStyle = rand() > 0.5
      ? `rgba(72,64,50,${rand() * 0.16})`
      : `rgba(12,11,9,${rand() * 0.2})`;
    g.beginPath();
    g.ellipse(rand() * 512, rand() * 512, 20 + rand() * 90, 16 + rand() * 60, rand() * 3, 0, Math.PI * 2);
    g.fill();
  }
  // 再老的屋子也会漏水：一块偏下的水印
  const cx = 150 + rand() * 200;
  const cy = 200 + rand() * 200;
  const stain = g.createRadialGradient(cx, cy, 8, cx, cy, 150);
  stain.addColorStop(0, 'rgba(46,38,26,0.42)');
  stain.addColorStop(0.6, 'rgba(34,30,22,0.22)');
  stain.addColorStop(1, 'rgba(30,28,24,0)');
  g.fillStyle = stain;
  g.beginPath();
  g.arc(cx, cy, 150, 0, Math.PI * 2);
  g.fill();
  // 崩开的细缝
  g.strokeStyle = 'rgba(10,9,7,0.5)';
  for (let i = 0; i < 5; i++) {
    let x = rand() * 512;
    let y = rand() * 512;
    g.lineWidth = 0.6 + rand();
    g.beginPath();
    g.moveTo(x, y);
    for (let s = 0; s < 16; s++) {
      x += (rand() - 0.5) * 24;
      y += (rand() - 0.5) * 20;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  grain(g, 512, 512, 16, 33);
  return canvas;
}

/* ---------- 电脑屏幕 ---------- */

function monitorCanvas(input: CanvasInput): HTMLCanvasElement {
  const W = 1024;
  const H = 640;
  const { canvas, g } = surface(W, H);
  const { copy, projects, email } = input;
  const t = copy.panels.computer;

  g.fillStyle = '#04070a';
  g.fillRect(0, 0, W, H);

  // 顶栏
  g.fillStyle = '#0a161c';
  g.fillRect(0, 0, W, 62);
  g.fillStyle = '#7fe3c0';
  g.font = mono(500, 20);
  g.fillText(`${input.brand} // 3088`, 28, 40);
  g.textAlign = 'right';
  g.fillStyle = '#3f7f6a';
  g.fillText('LINK 0.71  ▲ OK', W - 28, 40);
  g.textAlign = 'left';

  // 左栏：作品
  const colX = 44;
  const colW = 560;
  g.fillStyle = '#e9fff4';
  g.font = serif(600, 34);
  g.fillText(t.worksTitle, colX, 138);
  g.fillStyle = '#2f6f5a';
  g.font = mono(400, 16);
  g.fillText(`${input.projects.length} ${t.unit}`, colX, 164);

  g.strokeStyle = 'rgba(80,180,150,0.25)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(colX, 184);
  g.lineTo(colX + colW, 184);
  g.stroke();

  let y = 224;
  for (let i = 0; i < input.projects.length && i < 6; i++) {
    const item = input.projects[i];
    g.fillStyle = '#1d3a34';
    g.fillRect(colX, y - 22, 34, 30);
    g.fillStyle = '#8ff0b6';
    g.font = mono(500, 20);
    g.fillText(String(i + 1).length < 2 ? `0${i + 1}` : String(i + 1), colX + 9, y);

    g.fillStyle = '#dff4e8';
    g.font = serif(500, 26);
    const title = item.title.length > 16 ? `${item.title.slice(0, 16)}…` : item.title;
    g.fillText(title, colX + 52, y);

    g.fillStyle = '#4d7a6b';
    g.font = mono(400, 17);
    g.fillText(item.year, colX + 430, y);
    y += 54;
  }

  // 右栏：接单广告
  const adX = 648;
  const adY = 108;
  const adW = W - adX - 44;
  const adH = H - adY - 96;
  g.strokeStyle = '#ff6938';
  g.lineWidth = 2;
  g.strokeRect(adX, adY, adW, adH);
  g.fillStyle = 'rgba(255,105,56,0.09)';
  g.fillRect(adX, adY, adW, adH);

  g.fillStyle = '#ff6938';
  g.font = serif(700, 40);
  g.fillText(t.adTitle, adX + 24, adY + 62);

  g.fillStyle = '#e7d8cf';
  g.font = serif(400, 20);
  const body = wrapText(g, t.adBody, adW - 48);
  let by = adY + 108;
  for (let i = 0; i < body.length && i < 8; i++) {
    g.fillText(body[i], adX + 24, by);
    by += 32;
  }

  g.fillStyle = '#0b0f0e';
  g.fillRect(adX + 24, adY + adH - 68, adW - 48, 44);
  g.fillStyle = '#ff6938';
  g.font = mono(500, 19);
  g.fillText(`${t.adCta}  ${email}`, adX + 38, adY + adH - 39);

  // 底部状态栏
  g.fillStyle = '#0a161c';
  g.fillRect(0, H - 40, W, 40);
  g.fillStyle = '#2f6f5a';
  g.font = mono(400, 15);
  g.fillText('PWR: CELL 41%  ·  NET: NONE  ·  UPTIME 3,140 DAYS', 24, H - 15);

  // 扫描线 + 暗角
  g.fillStyle = 'rgba(0,0,0,0.16)';
  for (let sy = 0; sy < H; sy += 3) g.fillRect(0, sy, W, 1);
  const vig = g.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.85);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.62)');
  g.fillStyle = vig;
  g.fillRect(0, 0, W, H);
  return canvas;
}

/* ---------- 墙上的纸 ---------- */

function paperBase(w: number, h: number, tone: string): { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const { canvas, g } = surface(w, h);
  g.fillStyle = tone;
  g.fillRect(0, 0, w, h);
  const rand = rng(w * 7 + h);
  for (let i = 0; i < 90; i++) {
    g.fillStyle = rand() > 0.5 ? `rgba(120,110,88,${rand() * 0.12})` : `rgba(60,52,36,${rand() * 0.12})`;
    g.beginPath();
    g.ellipse(rand() * w, rand() * h, 10 + rand() * 50, 8 + rand() * 40, rand() * 3, 0, Math.PI * 2);
    g.fill();
  }
  return { canvas, g };
}

function posterNoticeCanvas(): HTMLCanvasElement {
  const W = 480;
  const H = 680;
  const { canvas, g } = paperBase(W, H, '#c9c0a6');
  g.fillStyle = '#8c2f22';
  g.fillRect(0, 0, W, 150);
  g.fillStyle = '#f2e7cf';
  g.font = serif(700, 62);
  g.textAlign = 'center';
  g.fillText('告　示', W / 2, 104);

  g.fillStyle = '#2a2318';
  g.font = serif(700, 54);
  g.fillText('请勿饮用海水', W / 2, 254);

  g.font = serif(400, 22);
  g.fillStyle = '#3c3324';
  const lines = ['海水中盐分过高，饮后三日即病。', '每人每日配给淡水 1.5 升，', '凭牌领取，不得代领。', '', '雨水请先煮沸，再分给儿童。'];
  let y = 322;
  for (const line of lines) {
    g.fillText(line, W / 2, y);
    y += 40;
  }

  g.strokeStyle = '#8c2f22';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(W / 2, 610, 52, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#8c2f22';
  g.font = serif(600, 22);
  g.fillText('第七区', W / 2, 604);
  g.fillText('配给署', W / 2, 630);
  g.textAlign = 'left';

  // 水泡烂的边角
  const rot = g.createLinearGradient(0, H, 0, H - 200);
  rot.addColorStop(0, 'rgba(38,52,48,0.5)');
  rot.addColorStop(1, 'rgba(38,52,48,0)');
  g.fillStyle = rot;
  g.fillRect(0, H - 200, W, 200);
  grain(g, W, H, 20, 404);
  return canvas;
}

function posterAdCanvas(): HTMLCanvasElement {
  const W = 480;
  const H = 680;
  const { canvas, g } = paperBase(W, H, '#d9c9a2');
  const sun = g.createRadialGradient(W / 2, 210, 20, W / 2, 210, 210);
  sun.addColorStop(0, 'rgba(255,214,120,0.95)');
  sun.addColorStop(1, 'rgba(255,214,120,0)');
  g.fillStyle = sun;
  g.fillRect(0, 0, W, 460);

  g.fillStyle = '#2b3f4a';
  g.font = serif(700, 66);
  g.textAlign = 'center';
  g.fillText('畅饮无限', W / 2, 300);
  g.font = serif(400, 26);
  g.fillText('纯净水年卡 · 每月 300 升', W / 2, 352);
  g.font = mono(400, 18);
  g.fillText('OLD WORLD UTILITIES · EST. 2024', W / 2, 396);
  g.textAlign = 'left';

  // 下半张被海水泡烂
  const rot = g.createLinearGradient(0, 400, 0, H);
  rot.addColorStop(0, 'rgba(30,48,52,0.15)');
  rot.addColorStop(0.4, 'rgba(26,44,48,0.78)');
  rot.addColorStop(1, 'rgba(14,26,30,0.95)');
  g.fillStyle = rot;
  g.fillRect(0, 400, W, H - 400);
  const rand = rng(8188);
  for (let i = 0; i < 60; i++) {
    g.fillStyle = `rgba(90,120,110,${rand() * 0.12})`;
    g.beginPath();
    g.ellipse(rand() * W, 400 + rand() * (H - 400), 20 + rand() * 60, 12 + rand() * 34, rand() * 3, 0, Math.PI * 2);
    g.fill();
  }

  // 红笔补的一句
  g.save();
  g.translate(W / 2, 470);
  g.rotate(-0.12);
  g.fillStyle = '#c8402c';
  g.font = serif(700, 46);
  g.textAlign = 'center';
  g.fillText('别　信', 0, 0);
  g.restore();
  g.textAlign = 'left';

  grain(g, W, H, 22, 55);
  return canvas;
}

function newspaperCanvas(copy: RoomCopy): HTMLCanvasElement {
  const W = 760;
  const H = 560;
  const { canvas, g } = paperBase(W, H, '#bdb6a2');
  const t = copy.panels.newspaper;
  const rand = rng(3311);

  g.strokeStyle = '#2c2a24';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(30, 34);
  g.lineTo(W - 30, 34);
  g.moveTo(30, 116);
  g.lineTo(W - 30, 116);
  g.stroke();

  g.fillStyle = '#221f1a';
  g.font = serif(700, 58);
  g.textAlign = 'center';
  g.fillText(t.masthead, W / 2, 96);
  g.font = mono(400, 16);
  g.textAlign = 'left';
  g.fillText(t.date, 34, 140);
  g.textAlign = 'right';
  g.fillText('¥ 3.00', W - 34, 140);
  g.textAlign = 'left';

  g.fillStyle = '#1b1915';
  g.font = serif(700, 38);
  const head = wrapText(g, t.headline, W - 68);
  let y = 194;
  for (const line of head) {
    g.fillText(line, 34, y);
    y += 44;
  }

  // 正文用细线模拟
  const colW = (W - 68 - 24) / 2;
  const cols = [34, 34 + colW + 24];
  let bodyY = y + 10;
  const maxY = H - 96;
  for (const cx of cols) {
    let cy = bodyY;
    while (cy < maxY) {
      g.fillStyle = `rgba(46,43,36,${0.5 + rand() * 0.35})`;
      g.fillRect(cx, cy, colW * (0.7 + rand() * 0.3), 3);
      cy += 13;
    }
  }

  // 折痕
  g.strokeStyle = 'rgba(60,55,44,0.5)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(W / 2, 126);
  g.lineTo(W / 2, H - 60);
  g.stroke();

  // 水渍
  const wet = g.createRadialGradient(W - 90, H - 70, 10, W - 90, H - 70, 150);
  wet.addColorStop(0, 'rgba(52,62,54,0.55)');
  wet.addColorStop(1, 'rgba(52,62,54,0)');
  g.fillStyle = wet;
  g.fillRect(W - 260, H - 240, 260, 240);
  grain(g, W, H, 18, 909);
  return canvas;
}

function farmCanvas(copy: RoomCopy): HTMLCanvasElement {
  const W = 640;
  const H = 840;
  const { canvas, g } = paperBase(W, H, '#cfc8ae');
  const t = copy.panels.farm;

  // 抬头
  g.fillStyle = '#2b2a22';
  g.font = serif(700, 46);
  g.fillText(t.heading, 46, 96);
  g.strokeStyle = 'rgba(43,42,34,0.45)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(46, 120);
  g.lineTo(W - 46, 120);
  g.stroke();

  let y = 190;
  for (const task of t.tasks) {
    g.strokeStyle = task.done ? '#3f6b4a' : '#5a5240';
    g.lineWidth = 2;
    g.strokeRect(46, y - 26, 32, 32);
    if (task.done) {
      g.strokeStyle = '#3f6b4a';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(53, y - 8);
      g.lineTo(62, y + 1);
      g.lineTo(74, y - 20);
      g.stroke();
    }
    g.fillStyle = task.done ? 'rgba(52,50,42,0.5)' : '#2b2a22';
    g.font = serif(400, 27);
    g.fillText(task.text, 96, y);
    if (task.done) {
      const wide = g.measureText(task.text).width;
      g.strokeStyle = 'rgba(52,50,42,0.45)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(96, y - 9);
      g.lineTo(96 + wide, y - 9);
      g.stroke();
    }
    y += 66;
  }

  g.fillStyle = 'rgba(43,42,34,0.7)';
  g.font = serif(400, 22);
  g.fillText(t.note, 46, y + 34);

  // 顶部两张胶带
  g.fillStyle = 'rgba(226,222,200,0.5)';
  g.fillRect(60, 8, 120, 34);
  g.fillRect(W - 190, 8, 120, 34);
  grain(g, W, H, 16, 1212);
  return canvas;
}

function doorNoticeCanvas(): HTMLCanvasElement {
  const W = 320;
  const H = 440;
  const { canvas, g } = paperBase(W, H, '#c2bba6');
  g.fillStyle = '#2a2419';
  g.font = serif(700, 52);
  g.textAlign = 'center';
  g.fillText('维护中', W / 2, 120);
  g.font = serif(400, 24);
  const lines = ['此门已封，请勿开启。', '门后有水。', '', '如需外出，走屋顶通道。'];
  let y = 190;
  for (const line of lines) {
    g.fillText(line, W / 2, y);
    y += 44;
  }
  g.strokeStyle = '#a83a2a';
  g.lineWidth = 4;
  g.beginPath();
  g.arc(W / 2, 360, 46, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#a83a2a';
  g.font = serif(700, 26);
  g.fillText('封', W / 2, 370);
  g.textAlign = 'left';
  grain(g, W, H, 18, 77);
  return canvas;
}

/* ---------- 物件 ---------- */

function robotPlateCanvas(maker: string): HTMLCanvasElement {
  const W = 340;
  const H = 220;
  const { canvas, g } = surface(W, H);
  g.fillStyle = '#3a3d3f';
  g.fillRect(0, 0, W, H);
  const rand = rng(4141);
  for (let i = 0; i < 120; i++) {
    g.fillStyle = `rgba(${20 + rand() * 60 | 0},${20 + rand() * 55 | 0},${18 + rand() * 50 | 0},${rand() * 0.35})`;
    g.fillRect(rand() * W, rand() * H, 6 + rand() * 40, 2 + rand() * 10);
  }
  // 铆钉
  const rivets = [
    [14, 14],
    [W - 14, 14],
    [14, H - 14],
    [W - 14, H - 14],
  ];
  for (const [cx, cy] of rivets) {
    g.fillStyle = '#767b7e';
    g.beginPath();
    g.arc(cx, cy, 6, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#edeae0';
    g.beginPath();
    g.arc(cx - 1.5, cy - 1.5, 2.2, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#d9d5c8';
  g.font = mono(500, 20);
  g.fillText('P-9  CARETAKER', 34, 68);
  g.fillStyle = '#a8a49a';
  g.font = mono(400, 15);
  const makerLine = maker.length > 26 ? maker.slice(0, 26) : maker;
  g.fillText(makerLine, 34, 100);

  // 条码
  let bx = 34;
  const rand2 = rng(9);
  while (bx < W - 34) {
    const w = 1 + Math.round(rand2() * 3);
    g.fillStyle = rand2() > 0.35 ? '#cfcabb' : 'rgba(0,0,0,0)';
    g.fillRect(bx, H - 62, w, 30);
    bx += w + 2;
  }
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(0, 0, W, H);
  grain(g, W, H, 22, 606);
  return canvas;
}

function radioCanvas(): HTMLCanvasElement {
  const W = 320;
  const H = 190;
  const { canvas, g } = surface(W, H);
  g.fillStyle = '#3b332c';
  g.fillRect(0, 0, W, H);
  const rand = rng(2323);
  for (let i = 0; i < 80; i++) {
    g.fillStyle = `rgba(${30 + rand() * 50 | 0},${24 + rand() * 40 | 0},${18 + rand() * 30 | 0},${rand() * 0.4})`;
    g.fillRect(0, rand() * H, W, 1 + rand() * 6);
  }
  // 喇叭网孔
  for (let y = 34; y < H - 30; y += 11) {
    for (let x = 26; x < 176; x += 11) {
      g.fillStyle = 'rgba(10,9,8,0.85)';
      g.beginPath();
      g.arc(x, y, 3.2, 0, Math.PI * 2);
      g.fill();
    }
  }
  // 刻度盘
  g.fillStyle = '#c7b98d';
  g.fillRect(198, 40, 96, 56);
  g.strokeStyle = 'rgba(40,34,24,0.7)';
  g.lineWidth = 1.5;
  for (let i = 0; i <= 12; i++) {
    const x = 202 + i * 7.8;
    g.beginPath();
    g.moveTo(x, 46);
    g.lineTo(x, 46 + (i % 3 === 0 ? 12 : 7));
    g.stroke();
  }
  g.strokeStyle = '#a83a2a';
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(238, 40);
  g.lineTo(238, 96);
  g.stroke();
  // 旋钮
  g.fillStyle = '#26211c';
  g.beginPath();
  g.arc(214, 138, 20, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#4d453c';
  g.beginPath();
  g.arc(214, 138, 14, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#26211c';
  g.fillRect(212, 128, 4, 12);
  grain(g, W, H, 20, 88);
  return canvas;
}

function windowCanvas(): HTMLCanvasElement {
  const W = 320;
  const H = 320;
  const { canvas, g } = surface(W, H);
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#4a6572');
  sky.addColorStop(0.42, '#33505e');
  sky.addColorStop(0.46, '#243c48');
  sky.addColorStop(1, '#0b1519');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  const rand = rng(1717);
  // 海雾
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(190,214,222,${rand() * 0.07})`;
    g.beginPath();
    g.ellipse(rand() * W, rand() * H * 0.6, 20 + rand() * 90, 6 + rand() * 24, 0, 0, Math.PI * 2);
    g.fill();
  }
  // 雨痕
  for (let i = 0; i < 140; i++) {
    const x = rand() * W;
    const y = rand() * H;
    g.strokeStyle = `rgba(200,220,228,${0.04 + rand() * 0.09})`;
    g.lineWidth = 1 + rand();
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x - 2 - rand() * 4, y + 12 + rand() * 40);
    g.stroke();
  }
  const vig = g.createRadialGradient(W / 2, H / 2, 30, W / 2, H / 2, H * 0.72);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.6)');
  g.fillStyle = vig;
  g.fillRect(0, 0, W, H);
  return canvas;
}

/* ---------- 天窗外：天与海 ---------- */

function skyCanvas(): HTMLCanvasElement {
  const W = 512;
  const H = 512;
  const { canvas, g } = surface(W, H);
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#93b6cf');
  sky.addColorStop(0.32, '#6c92ad');
  sky.addColorStop(0.56, '#4c7089');
  sky.addColorStop(0.62, '#3c5b72');
  sky.addColorStop(1, '#16262f');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  const rand = rng(3088);
  // 低垂的云带
  for (let i = 0; i < 64; i++) {
    g.fillStyle = `rgba(226,238,246,${0.04 + rand() * 0.1})`;
    g.beginPath();
    g.ellipse(rand() * W, rand() * H * 0.56, 30 + rand() * 120, 4 + rand() * 16, 0, 0, Math.PI * 2);
    g.fill();
  }
  // 云缝里漏下来的日光
  const sun = g.createRadialGradient(W * 0.68, H * 0.15, 6, W * 0.68, H * 0.15, 190);
  sun.addColorStop(0, 'rgba(255,246,222,0.46)');
  sun.addColorStop(0.35, 'rgba(228,238,244,0.15)');
  sun.addColorStop(1, 'rgba(228,238,244,0)');
  g.fillStyle = sun;
  g.fillRect(0, 0, W, H * 0.68);

  // 海平线
  const horizon = H * 0.6;
  g.fillStyle = 'rgba(216,234,242,0.46)';
  g.fillRect(0, horizon - 2, W, 3);
  // 海面：一层层横向的浪光，越近越大
  for (let i = 0; i < 360; i++) {
    const t = rand();
    const y = horizon + t * t * (H - horizon);
    const w = 6 + rand() * 70 * (0.3 + t);
    g.strokeStyle = `rgba(${(180 + rand() * 60) | 0},${(208 + rand() * 40) | 0},${(220 + rand() * 30) | 0},${0.05 + rand() * 0.22})`;
    g.lineWidth = 0.8 + rand() * 1.6;
    g.beginPath();
    g.moveTo(rand() * W - w, y);
    g.lineTo(rand() * W + w, y);
    g.stroke();
  }
  // 远处的浪脊
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `rgba(228,240,246,${0.04 + rand() * 0.1})`;
    g.beginPath();
    g.ellipse(rand() * W, horizon + rand() * (H - horizon) * 0.5, 20 + rand() * 90, 1.5 + rand() * 3, 0, 0, Math.PI * 2);
    g.fill();
  }
  // 玻璃上的水痕
  for (let i = 0; i < 90; i++) {
    const x = rand() * W;
    const y = rand() * H;
    g.strokeStyle = `rgba(228,240,248,${0.03 + rand() * 0.07})`;
    g.lineWidth = 1 + rand();
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x - 1 - rand() * 3, y + 10 + rand() * 34);
    g.stroke();
  }
  // 开口的暗角，让天窗看着更深
  const vig = g.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, H * 0.78);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(2,6,10,0.5)');
  g.fillStyle = vig;
  g.fillRect(0, 0, W, H);
  return canvas;
}

/* ---------- 凹凸图：让平面在侧光下不再是平的 ---------- */

function gray(v: number): string {
  const n = clamp255(v) | 0;
  return `rgb(${n},${n},${n})`;
}

function floodMarksCanvas(): HTMLCanvasElement {
  const { canvas, g } = surface(180, 520);
  const marks = [
    { y: 430, year: '2056' },
    { y: 358, year: '2094' },
    { y: 280, year: '2187' },
    { y: 196, year: '2431' },
    { y: 112, year: '3088' },
  ];
  g.fillStyle = 'rgba(188,176,146,0.16)';
  g.fillRect(0, 0, 180, 520);
  g.strokeStyle = 'rgba(245,238,214,0.95)';
  g.fillStyle = 'rgba(245,238,214,0.9)';
  g.lineWidth = 3;
  g.font = '600 20px ui-monospace, monospace';
  for (const mark of marks) {
    g.beginPath();
    g.moveTo(14, mark.y);
    g.lineTo(150 + (mark.year === '3088' ? 18 : 0), mark.y);
    g.stroke();
    g.fillText(mark.year, 20, mark.y - 10);
    // 刻痕两端毛糙一点
    g.beginPath();
    g.moveTo(14, mark.y - 4);
    g.lineTo(20, mark.y + 3);
    g.moveTo(150, mark.y - 3);
    g.lineTo(156, mark.y + 4);
    g.stroke();
  }
  g.fillStyle = 'rgba(180,170,145,0.42)';
  g.font = '13px ui-monospace, monospace';
  g.fillText('HIGH WATER', 20, 486);
  return canvas;
}

function workBadgeCanvas(): HTMLCanvasElement {
  const { canvas, g } = paperBase(260, 160, '#c8c0a6');
  g.fillStyle = '#3d4c55';
  g.fillRect(0, 0, 260, 34);
  g.fillStyle = '#e7e4d8';
  g.font = '600 15px system-ui, sans-serif';
  g.fillText('第七区 / SECTOR 07', 14, 23);
  g.fillStyle = '#2c2b26';
  g.font = '600 24px system-ui, sans-serif';
  g.fillText('鹿码人', 14, 76);
  g.font = '14px system-ui, sans-serif';
  g.fillText('独立开发者 / 全栈工程师', 14, 100);
  g.fillStyle = 'rgba(42,40,34,0.45)';
  g.beginPath();
  g.arc(206, 84, 34, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#c8c0a6';
  g.fillRect(206, 84, 34, 34);
  g.fillStyle = '#6b6658';
  g.font = '10px ui-monospace, monospace';
  g.fillText('3088-P9-0417', 14, 142);
  return canvas;
}

function rationCardsCanvas(): HTMLCanvasElement {
  const { canvas, g } = paperBase(260, 190, '#d6cdb2');
  const cards = [
    { year: '2056', amount: '2.0 L', y: 18 },
    { year: '2094', amount: '1.8 L', y: 72 },
    { year: '3088', amount: '1.5 L', y: 126 },
  ];
  for (const card of cards) {
    g.fillStyle = '#e5dcc2';
    g.fillRect(12, card.y, 236, 48);
    g.strokeStyle = 'rgba(74,68,54,0.5)';
    g.lineWidth = 1;
    g.strokeRect(12, card.y, 236, 48);
    g.fillStyle = '#4b4638';
    g.font = '600 17px ui-monospace, monospace';
    g.fillText(card.year, 24, card.y + 31);
    g.font = '600 15px system-ui, sans-serif';
    g.fillText('淡水配给', 92, card.y + 20);
    g.font = '600 19px ui-monospace, monospace';
    g.fillText(card.amount, 176, card.y + 32);
  }
  return canvas;
}

function wallBumpCanvas(): HTMLCanvasElement {
  const { canvas, g } = surface(512, 512);
  g.fillStyle = gray(128);
  g.fillRect(0, 0, 512, 512);
  const rand = rng(4031);
  // 抹灰的起伏：大大小小的疙瘩
  for (let i = 0; i < 240; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 5 + rand() * 34;
    g.fillStyle = gray(128 + (rand() - 0.5) * 74);
    g.beginPath();
    g.ellipse(x, y, r, r * (0.5 + rand() * 0.9), rand() * 3.14, 0, Math.PI * 2);
    g.fill();
  }
  // 剥落处凹下去的坑
  for (let i = 0; i < 30; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 8 + rand() * 26;
    g.fillStyle = gray(94);
    g.beginPath();
    g.moveTo(x, y);
    for (let s = 0; s < 8; s++) {
      const a = (s / 8) * Math.PI * 2;
      const rr = r * (0.5 + rand() * 0.9);
      g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
  }
  // 裂缝：一道道凹槽
  g.strokeStyle = 'rgba(28,28,28,0.9)';
  for (let i = 0; i < 8; i++) {
    let x = rand() * 512;
    let y = rand() * 512;
    g.lineWidth = 0.8 + rand() * 1.6;
    g.beginPath();
    g.moveTo(x, y);
    for (let s = 0; s < 22; s++) {
      x += (rand() - 0.5) * 24;
      y += (rand() - 0.3) * 20;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  // 潮线在凹凸图里也是浅浅的凹槽
  [438, 372, 308, 246, 182].forEach((y, i) => {
    g.strokeStyle = `rgba(72,72,72,${0.35 + i * 0.05})`;
    g.lineWidth = 1.4 + i * 0.3;
    g.beginPath();
    for (let x = 0; x <= 512; x += 8) {
      const yy = y + Math.sin(x * 0.035 + i * 2) * 3;
      if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy);
    }
    g.stroke();
  });
  grain(g, 512, 512, 20, 611);
  return canvas;
}

function floorBumpCanvas(): HTMLCanvasElement {
  const { canvas, g } = surface(512, 512);
  g.fillStyle = gray(126);
  g.fillRect(0, 0, 512, 512);
  const rand = rng(1919);
  // 石面本身的粗糙
  for (let i = 0; i < 160; i++) {
    g.fillStyle = gray(126 + (rand() - 0.5) * 46);
    g.beginPath();
    g.ellipse(rand() * 512, rand() * 512, 8 + rand() * 40, 6 + rand() * 26, rand() * 3.14, 0, Math.PI * 2);
    g.fill();
  }
  // 石板缝：一圈凹槽
  g.strokeStyle = 'rgba(48,48,48,0.95)';
  g.lineWidth = 3;
  for (let i = 0; i <= 4; i++) {
    const p = i * 128;
    g.beginPath();
    g.moveTo(p, 0);
    g.lineTo(p, 512);
    g.moveTo(0, p);
    g.lineTo(512, p);
    g.stroke();
  }
  grain(g, 512, 512, 16, 733);
  return canvas;
}

function woodCanvas(): HTMLCanvasElement {
  const { canvas, g } = surface(512, 512);
  g.fillStyle = '#4a3a24';
  g.fillRect(0, 0, 512, 512);
  const rand = rng(7788);
  for (let i = 0; i < 80; i++) {
    const y = rand() * 512;
    g.strokeStyle = `rgba(${(22 + rand() * 42) | 0},${(15 + rand() * 30) | 0},${(8 + rand() * 20) | 0},${0.22 + rand() * 0.42})`;
    g.lineWidth = 1 + rand() * 5;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) {
      g.lineTo(x, y + Math.sin((x + i * 37) * 0.012) * (2 + rand() * 8));
    }
    g.stroke();
  }
  for (let i = 0; i < 7; i++) {
    const cx = rand() * 512;
    const cy = rand() * 512;
    const knot = g.createRadialGradient(cx, cy, 1, cx, cy, 12 + rand() * 18);
    knot.addColorStop(0, 'rgba(28,18,9,0.9)');
    knot.addColorStop(1, 'rgba(28,18,9,0)');
    g.fillStyle = knot;
    g.beginPath();
    g.arc(cx, cy, 30, 0, Math.PI * 2);
    g.fill();
  }
  grain(g, 512, 512, 20, 455);
  return canvas;
}

function woodBumpCanvas(): HTMLCanvasElement {
  const { canvas, g } = surface(512, 512);
  g.fillStyle = gray(130);
  g.fillRect(0, 0, 512, 512);
  const rand = rng(3177);
  for (let i = 0; i < 90; i++) {
    const y = rand() * 512;
    g.strokeStyle = `rgba(60,60,60,${0.3 + rand() * 0.5})`;
    g.lineWidth = 1 + rand() * 4;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) {
      g.lineTo(x, y + Math.sin((x + i * 37) * 0.012) * (2 + rand() * 7));
    }
    g.stroke();
  }
  grain(g, 512, 512, 24, 881);
  return canvas;
}

/* ---------- 墙上的日历 ---------- */

function calendarCanvas(): HTMLCanvasElement {
  const W = 384;
  const H = 512;
  const { canvas, g } = paperBase(W, H, '#c6bfa4');

  const roomDate = getRoomDate();
  g.fillStyle = '#2f3d46';
  g.fillRect(0, 0, W, 104);
  g.fillStyle = '#e9f3f5';
  g.font = mono(600, 34);
  g.fillText(`${roomDate.year} · ${String(roomDate.month).padStart(2, '0')}`, 28, 62);
  g.fillStyle = '#8fb4c0';
  g.font = mono(400, 15);
  g.fillText('SEA LEVEL +0.7 m / MO', 28, 88);

  g.font = mono(500, 16);
  g.fillStyle = '#3a4a44';
  const weekdays = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  for (let i = 0; i < 7; i++) g.fillText(weekdays[i], 30 + i * 48, 148);

  // 日历按真实推进：月份天数、起始星期都跟着变，今天用红框标出来
  const daysInMonth = new Date(Date.UTC(roomDate.year, roomDate.month, 0)).getUTCDate();
  const firstCol = (new Date(Date.UTC(roomDate.year, roomDate.month - 1, 1)).getUTCDay() + 6) % 7;
  g.font = mono(400, 20);
  for (let d = 1; d <= daysInMonth; d++) {
    const idx = firstCol + d - 1;
    const col = idx % 7;
    const row = Math.floor(idx / 7);
    const x = 30 + col * 48;
    const y = 194 + row * 44;
    if (d === roomDate.day) {
      g.fillStyle = 'rgba(168,58,42,0.14)';
      g.fillRect(x - 5, y - 24, 36, 31);
      g.strokeStyle = 'rgba(168,58,42,0.85)';
      g.lineWidth = 1.5;
      g.strokeRect(x - 5, y - 24, 36, 31);
    }
    g.fillStyle = d === roomDate.day ? '#8c2f22' : col >= 5 ? '#7a4a3a' : '#26261f';
    g.fillText(d < 10 ? `0${d}` : String(d), x, y);
  }

  g.fillStyle = 'rgba(168,58,42,0.9)';
  g.font = serif(400, 18);
  g.fillText('等船 · 带水', 28, H - 44);
  g.strokeStyle = 'rgba(168,58,42,0.7)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(28, H - 36);
  g.lineTo(190, H - 36);
  g.stroke();

  grain(g, W, H, 16, 626);
  return canvas;
}

/* ---------- 桌上的日记（摊开的两页） ---------- */

function diaryCanvas(copy: RoomCopy): HTMLCanvasElement {
  const W = 768;
  const H = 512;
  const { canvas, g } = paperBase(W, H, '#d8d1b8');
  const t = copy.panels.diary;

  // 中缝的阴影
  const spine = g.createLinearGradient(W / 2 - 40, 0, W / 2 + 40, 0);
  spine.addColorStop(0, 'rgba(50,42,30,0)');
  spine.addColorStop(0.5, 'rgba(50,42,30,0.4)');
  spine.addColorStop(1, 'rgba(50,42,30,0)');
  g.fillStyle = spine;
  g.fillRect(W / 2 - 40, 0, 80, H);

  // 双面横格
  g.strokeStyle = 'rgba(96,110,120,0.28)';
  g.lineWidth = 1;
  for (let y = 64; y < H - 24; y += 30) {
    g.beginPath();
    g.moveTo(34, y);
    g.lineTo(W / 2 - 34, y);
    g.moveTo(W / 2 + 34, y);
    g.lineTo(W - 34, y);
    g.stroke();
  }

  // 左页：前几条
  g.fillStyle = '#332c22';
  let y = 96;
  const left = t.entries.slice(0, 3);
  for (const entry of left) {
    g.font = mono(600, 19);
    g.fillStyle = '#5a4a30';
    g.fillText(entry.date, 40, y);
    g.font = serif(400, 21);
    g.fillStyle = '#332c22';
    const lines = wrapText(g, entry.text, W / 2 - 84);
    for (let i = 0; i < lines.length && i < 3; i++) {
      g.fillText(lines[i], 40, y + 28 + i * 30);
    }
    y += 30 + Math.min(lines.length, 3) * 30 + 22;
  }

  // 右页：最后一条 + 折角
  g.font = mono(600, 19);
  g.fillStyle = '#5a4a30';
  g.fillText(t.entries[t.entries.length - 1].date, W / 2 + 40, 96);
  g.font = serif(400, 21);
  g.fillStyle = '#332c22';
  const lastLines = wrapText(g, t.entries[t.entries.length - 1].text, W / 2 - 84);
  for (let i = 0; i < lastLines.length && i < 4; i++) {
    g.fillText(lastLines[i], W / 2 + 40, 124 + i * 30);
  }

  g.save();
  g.translate(W / 2 + 60, H - 116);
  g.rotate(-0.045);
  g.fillStyle = 'rgba(168,58,42,0.85)';
  g.font = serif(700, 34);
  g.fillText('编号最后四位', 0, 0);
  g.restore();

  // 右下角折起来的页角
  g.fillStyle = 'rgba(120,110,88,0.5)';
  g.beginPath();
  g.moveTo(W - 34, H - 96);
  g.lineTo(W - 34, H - 34);
  g.lineTo(W - 96, H - 34);
  g.closePath();
  g.fill();

  grain(g, W, H, 15, 2929);
  return canvas;
}

/* ---------- 铁皮箱上的标签 ---------- */

function boxTagCanvas(copy: RoomCopy): HTMLCanvasElement {
  const W = 384;
  const H = 256;
  const { canvas, g } = paperBase(W, H, '#cfc5a8');

  g.strokeStyle = 'rgba(138,47,34,0.75)';
  g.lineWidth = 3;
  g.strokeRect(16, 16, W - 32, H - 32);

  g.fillStyle = '#3a2e1e';
  g.font = serif(700, 30);
  const tagLines = wrapText(g, copy.panels.box.tag, W - 96);
  let y = 76;
  for (let i = 0; i < tagLines.length && i < 2; i++) {
    g.fillText(tagLines[i], 34, y);
    y += 36;
  }

  g.fillStyle = '#5a4a30';
  g.font = mono(500, 20);
  g.fillText('NO. 07-0417', 34, y + 16);

  g.strokeStyle = 'rgba(138,47,34,0.6)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(34, y + 34);
  g.lineTo(W - 34, y + 34);
  g.stroke();

  g.save();
  g.translate(W - 92, H - 76);
  g.rotate(-0.18);
  g.strokeStyle = 'rgba(138,47,34,0.72)';
  g.lineWidth = 4;
  g.strokeRect(-56, -28, 112, 56);
  g.fillStyle = 'rgba(138,47,34,0.78)';
  g.font = serif(700, 24);
  g.textAlign = 'center';
  g.fillText('已配给', 0, 9);
  g.restore();
  g.textAlign = 'left';

  grain(g, W, H, 18, 824);
  return canvas;
}

/* ---------- 出口 ---------- */

/** 同一份文案只画一次贴图：离开房间再进来就不用重跑一遍 Canvas 绘制 */
const canvasCache = new WeakMap<RoomCopy, RoomCanvases>();

export function buildRoomCanvases(input: CanvasInput): RoomCanvases {
  const hit = canvasCache.get(input.copy);
  if (hit) return hit;
  const built: RoomCanvases = {
    wall: wallCanvas(),
    wallBump: wallBumpCanvas(),
    floodMarks: floodMarksCanvas(),
    workBadge: workBadgeCanvas(),
    rationCards: rationCardsCanvas(),
    floor: floorCanvas(),
    floorBump: floorBumpCanvas(),
    ceil: ceilCanvas(),
    wood: woodCanvas(),
    woodBump: woodBumpCanvas(),
    monitor: monitorCanvas(input),
    posterNotice: posterNoticeCanvas(),
    posterAd: posterAdCanvas(),
    newspaper: newspaperCanvas(input.copy),
    farm: farmCanvas(input.copy),
    robotPlate: robotPlateCanvas(input.maker),
    radio: radioCanvas(),
    doorNotice: doorNoticeCanvas(),
    window: windowCanvas(),
    calendar: calendarCanvas(),
    diary: diaryCanvas(input.copy),
    boxTag: boxTagCanvas(input.copy),
    sky: skyCanvas(),
  };
  canvasCache.set(input.copy, built);
  return built;
}
