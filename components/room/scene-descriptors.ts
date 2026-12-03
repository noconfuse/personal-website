/** P-9 生成的场景补丁描述符：主线程和 Worker 共用的类型与校验。 */

export type Vec3 = [number, number, number];

export type SceneObjectKind =
  | 'text3d' | 'box' | 'sphere' | 'torus' | 'light' | 'spot'
  | 'cylinder' | 'cone' | 'plane' | 'crystal' | 'poster' | 'particles';

export const SCENE_MATERIALS = ['neon', 'metal', 'glass', 'wood', 'paper', 'matte'] as const;
export type SceneMaterial = typeof SCENE_MATERIALS[number];

export const SCENE_POSTER_STYLES = ['poster', 'screen', 'note', 'art'] as const;
export type ScenePosterStyle = typeof SCENE_POSTER_STYLES[number];

export const SCENE_PARTICLE_KINDS = ['dust', 'firefly', 'rain'] as const;
export type SceneParticleKind = typeof SCENE_PARTICLE_KINDS[number];

export type SceneKeyframe = {
  /** 0 ~ 1 的循环位置 */
  t: number;
  position?: Vec3;
  rotation?: Vec3;
  scale?: Vec3 | number;
};

export type SceneObjectDesc = {
  id: string;
  kind: SceneObjectKind;
  text?: string;
  color?: string;
  size?: number;
  glow?: number;
  position: Vec3;
  rotation?: Vec3;
  scale?: Vec3 | number;
  width?: number;
  height?: number;
  depth?: number;
  radius?: number;
  tube?: number;
  radiusTop?: number;
  radiusBottom?: number;
  segments?: number;
  intensity?: number;
  /** spot 专用：灯照向哪里、光锥多宽、照多远 */
  target?: Vec3;
  angle?: number;
  distance?: number;
  /** 通用材质：默认按类型给，也可显式指定 */
  material?: SceneMaterial;
  /** 0.15 ~ 1；玻璃、幽灵物件用它 */
  opacity?: number;
  /** 额外自发光 0 ~ 3 */
  emissive?: number;
  /** poster 专用：Canvas 2D 画出来的海报 / 屏幕 / 便签 / 抽象画 */
  title?: string;
  body?: string;
  footer?: string;
  style?: ScenePosterStyle;
  bg?: string;
  fg?: string;
  /** particles 专用：数量、点大小、扩散范围、速度、样式 */
  count?: number;
  particleSize?: number;
  spread?: number;
  speed?: number;
  particleKind?: SceneParticleKind;
  /** 这个物件每小时额外耗电，0.1 ~ 1.2 */
  draw?: number;
};

export type SceneAnimKind = 'float' | 'spin' | 'pulse' | 'flicker' | 'sweep' | 'keyframes';

export type SceneAnimDesc = {
  id: string;
  type: SceneAnimKind;
  axis?: 'x' | 'y' | 'z';
  amplitude?: number;
  speed?: number;
  /** keyframes 专用：按 t 循环插值 */
  frames?: SceneKeyframe[];
};

/** 整体氛围预设：只改灯光/雾/泛光，不碰房间故事和贴图 */
export const SCENE_MOODS = ['default', 'ktv', 'night', 'warm', 'cold'] as const;
export type SceneMood = typeof SCENE_MOODS[number];

/**
 * 房间自带结构的表面编辑。只允许改颜色 / 玻璃透明度 / 窗开合，
 * 不开放移动、删除、换几何——那会破坏固定热区、故事线索和房间边界。
 */
export const FIXED_STYLE_TARGETS = [
  'wall-back', 'wall-left', 'wall-right', 'wall-front',
  'ceiling', 'floor', 'window', 'door',
] as const;
export type FixedStyleTarget = typeof FIXED_STYLE_TARGETS[number];
/**
 * 固定结构的「玩家视角方位」。P-9 看不见画面，id 里的 back/front 是坐标命名，
 * 和玩家眼里的「面前/身后」正好相反：wall-back 是玩家正对着的墙，wall-front 才是身后那面。
 * 读数里带上这个标签，避免它把「身后的墙」错配到右墙 (x=2.6)。
 */
export const FIXED_STYLE_LABELS: Record<FixedStyleTarget, { zh: string; en: string }> = {
  'wall-back': { zh: '你正对着、带窗和书桌的那面墙', en: 'the wall you face, with the window and desk' },
  'wall-front': { zh: '你身后那面墙', en: 'the wall behind you' },
  'wall-left': { zh: '你左手边的墙（屏幕左）', en: 'the wall on your left (screen left)' },
  'wall-right': { zh: '你右手边的墙（屏幕右，x=2.6）', en: 'the wall on your right (screen right, x=2.6)' },
  'ceiling': { zh: '头顶天花板', en: 'ceiling overhead' },
  'floor': { zh: '脚下的地板', en: 'floor underfoot' },
  'window': { zh: '你正对着的窗', en: 'the window in front of you' },
  'door': { zh: '你正对着、封死的门', en: 'the sealed door in front of you' },
};
export type SceneFixedEdit = {
  id: FixedStyleTarget;
  /** #rrggbb，作为表面色调叠在原有贴图上 */
  color?: string;
  /** 只有 window 的玻璃有效，0.1 ~ 1 */
  opacity?: number;
  /** 只有 window 有效，0 = 关，1 = 全开 */
  open?: number;
};

/**
 * 房间里原有的灯（不是新加的灯）：改这些灯本身，而不是再 room.add 一盏。
 * color/intensity 对所有灯有效；beam/shape/material 只有主灯 ceiling 有灯罩和灯泡几何可改。
 * 强度是倍率，仍乘在电量档位上——断电时灯照旧灭，改灯不能绕过供电。
 */
export const LAMP_TARGETS = ['ceiling', 'monitor', 'window', 'sky'] as const;
export type LampTarget = typeof LAMP_TARGETS[number];
export const LAMP_BEAMS = ['point', 'spot', 'glow'] as const;
export type LampBeam = typeof LAMP_BEAMS[number];
export const LAMP_SHAPES = ['cone', 'globe', 'ring', 'bare'] as const;
export type LampShape = typeof LAMP_SHAPES[number];
export const LAMP_MATERIALS = ['filament', 'frosted', 'neon'] as const;
export type LampMaterial = typeof LAMP_MATERIALS[number];

export const LAMP_LABELS: Record<LampTarget, { zh: string; en: string }> = {
  ceiling: { zh: '头顶那盏主灯', en: 'the main ceiling lamp' },
  monitor: { zh: '显示器的冷光', en: 'the monitor glow' },
  window: { zh: '窗缝漏进来的海光', en: 'the light through the window' },
  sky: { zh: '天窗的光', en: 'the skylight' },
};

export type SceneLampEdit = {
  id: LampTarget;
  /** #rrggbb 灯光颜色 */
  color?: string;
  /** 0 ~ 2 的亮度倍率，乘在电量档位上 */
  intensity?: number;
  /** 发光方式：全向 / 聚光 / 只留灯泡微光。只有 ceiling */
  beam?: LampBeam;
  /** 灯罩形状。只有 ceiling */
  shape?: LampShape;
  /** 灯泡发光质感。只有 ceiling */
  material?: LampMaterial;
};

export type SceneRunResult = {
  source: string;
  note: string;
  objects: SceneObjectDesc[];
  animations: SceneAnimDesc[];
  /** 固定结构的表面编辑；旧存档没有这个字段，读取时当空数组 */
  edits: SceneFixedEdit[];
  /** 原有灯具的编辑；旧存档没有这个字段，读取时当空数组 */
  lamps: SceneLampEdit[];
  draw: number;
  mood: SceneMood;
  createdAt: string;
};

export const MAX_SCENE_CODE_CHARS = 8000;
/** 一棵挂满灯球的树就能吃掉几十件，60 太紧；200 件仍是可控的渲染量。 */
export const MAX_SCENE_OBJECTS = 200;
export const MAX_SCENE_ANIMATIONS = 60;
export const MAX_SCENE_DRAW = 4;

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,48}$/;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
export const OBJECT_KINDS: readonly SceneObjectKind[] = [
  'text3d', 'box', 'sphere', 'torus', 'light', 'spot',
  'cylinder', 'cone', 'plane', 'crystal', 'poster', 'particles',
];
const ANIM_KINDS: readonly SceneAnimKind[] = ['float', 'spin', 'pulse', 'flicker', 'sweep', 'keyframes'];

function num(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function vec3(value: unknown, fallback: Vec3, min: number, max: number): Vec3 {
  if (!Array.isArray(value) || value.length !== 3) return fallback;
  return [num(value[0], fallback[0], min, max), num(value[1], fallback[1], min, max), num(value[2], fallback[2], min, max)];
}

function enumStr<T extends string>(value: unknown, values: readonly T[], fallback: T): T {
  return typeof value === 'string' && (values as readonly string[]).includes(value.toLowerCase())
    ? value.toLowerCase() as T
    : fallback;
}

function enumOpt<T extends string>(value: unknown, values: readonly T[]): T | undefined {
  return typeof value === 'string' && (values as readonly string[]).includes(value.toLowerCase())
    ? value.toLowerCase() as T
    : undefined;
}

function hex(value: unknown, fallback: string): string {
  return typeof value === 'string' && HEX_COLOR.test(value) ? value : fallback;
}

function defaultDraw(kind: SceneObjectKind): number {
  if (kind === 'spot') return 0.6;
  if (kind === 'light') return 0.5;
  if (kind === 'particles') return 0.5;
  if (kind === 'text3d' || kind === 'poster') return 0.4;
  return 0.2;
}

function keyframes(value: unknown): SceneKeyframe[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 8).flatMap((raw, index): SceneKeyframe[] => {
    if (!raw || typeof raw !== 'object') return [];
    const frame = raw as Partial<SceneKeyframe>;
    const next: SceneKeyframe = { t: num(frame.t, index / 7, 0, 1) };
    if (Array.isArray(frame.position)) next.position = vec3(frame.position, [0, 1.4, -2], -3, 3);
    if (Array.isArray(frame.rotation)) next.rotation = vec3(frame.rotation, [0, 0, 0], -Math.PI * 2, Math.PI * 2);
    if (frame.scale !== undefined) {
      next.scale = typeof frame.scale === 'number'
        ? num(frame.scale, 1, 0.2, 3)
        : vec3(frame.scale, [1, 1, 1], 0.2, 3);
    }
    return [next];
  });
}

/** 主线程校验：Worker 里出来的东西一律当作不可信输入。 */
export function validateSceneResult(input: unknown, source: string, note = ''): SceneRunResult {
  if (!input || typeof input !== 'object') throw new Error('场景代码没有产出任何对象。');
  const data = input as { objects?: unknown; animations?: unknown; edits?: unknown; lamps?: unknown; ops?: unknown; mood?: unknown };
  if (!Array.isArray(data.objects)) throw new Error('场景代码没有产出物件列表。');
  // ops 由 Worker 统计；允许把最后一个物件删掉，但空代码不能悄悄清空房间
  const ops = typeof data.ops === 'number' && Number.isFinite(data.ops)
    ? data.ops
    : data.objects.length;
  if (data.objects.length === 0 && ops <= 0) throw new Error('场景代码没有新增或删除任何物件。');
  if (data.objects.length > MAX_SCENE_OBJECTS) throw new Error(`物件太多，最多 ${MAX_SCENE_OBJECTS} 个。`);
  const mood = enumStr(data.mood, SCENE_MOODS, 'default');

  const seen = new Set<string>();
  const objects: SceneObjectDesc[] = data.objects.map((raw, index) => {
    if (!raw || typeof raw !== 'object') throw new Error(`第 ${index + 1} 个物件格式不对。`);
    const item = raw as Partial<SceneObjectDesc> & { shape?: unknown; type?: unknown };
    const id = typeof item.id === 'string' && ID_PATTERN.test(item.id) ? item.id : `obj-${index + 1}`;
    if (seen.has(id)) throw new Error(`物件 id 重复：${id}`);
    seen.add(id);
    // 模型有时写 shape / type 而不是 kind，三种都认
    const rawKind = [item.kind, item.shape, item.type].find(
      (value): value is string => typeof value === 'string' && OBJECT_KINDS.includes(value.toLowerCase() as SceneObjectKind),
    );
    if (!rawKind) throw new Error(`不支持的物件类型：${String(item.kind ?? item.shape ?? item.type)}`);
    const kind = rawKind.toLowerCase() as SceneObjectKind;
    const desc: SceneObjectDesc = {
      id,
      kind,
      color: hex(item.color, '#8fd8ff'),
      position: vec3(item.position, [0, 1.4, -2], -3, 3),
      rotation: vec3(item.rotation, [0, 0, 0], -Math.PI * 2, Math.PI * 2),
      scale: typeof item.scale === 'number'
        ? num(item.scale, 1, 0.2, 3)
        : vec3(item.scale, [1, 1, 1], 0.2, 3),
      material: enumStr(item.material, SCENE_MATERIALS, kind === 'text3d' ? 'neon' : 'matte'),
      opacity: num(item.opacity, 1, 0.15, 1),
      emissive: num(item.emissive, 0, 0, 3),
      draw: num(item.draw, defaultDraw(kind), 0, 1.2),
    };
    if (kind === 'text3d') {
      desc.text = String(item.text ?? '').slice(0, 24);
      desc.size = num(item.size, 0.5, 0.15, 1.2);
      desc.glow = num(item.glow, 1, 0.2, 3);
      if (!desc.text.trim()) throw new Error('霓虹文字不能为空。');
    }
    if (kind === 'box' || kind === 'plane') {
      desc.width = num(item.width, kind === 'plane' ? 1 : 0.4, 0.05, 3);
      desc.height = num(item.height, kind === 'plane' ? 1 : 0.4, 0.05, 3);
      desc.depth = num(item.depth, 0.1, 0.05, 2);
    }
    if (kind === 'sphere' || kind === 'torus' || kind === 'crystal' || kind === 'cylinder' || kind === 'cone') {
      desc.radius = num(item.radius, 0.3, 0.05, 1.5);
      if (kind === 'torus') desc.tube = num(item.tube, 0.05, 0.01, 0.3);
      if (kind === 'cylinder' || kind === 'cone') {
        desc.radiusTop = num(item.radiusTop, kind === 'cone' ? 0.02 : 0.24, 0.02, 1.5);
        desc.radiusBottom = num(item.radiusBottom, 0.24, 0.02, 1.5);
        desc.height = num(item.height, 0.6, 0.05, 2);
        desc.segments = Math.round(num(item.segments, 16, 6, 32));
      }
    }
    if (kind === 'light') desc.intensity = num(item.intensity, 1, 0.1, 4);
    if (kind === 'spot') {
      desc.target = vec3(item.target, [0, 0.4, -2], -3, 3);
      desc.angle = num(item.angle, 0.38, 0.12, 0.9);
      desc.distance = num(item.distance, 5, 1, 8);
      desc.intensity = num(item.intensity, 8, 0.5, 24);
    }
    if (kind === 'poster') {
      desc.title = String(item.title ?? '').slice(0, 40);
      desc.body = String(item.body ?? '').replace(/\s+/g, ' ').slice(0, 220);
      desc.footer = String(item.footer ?? '').slice(0, 60);
      desc.style = enumStr(item.style, SCENE_POSTER_STYLES, 'poster');
      desc.bg = hex(item.bg, '#101014');
      desc.fg = hex(item.fg, '#f2e9d0');
      desc.width = num(item.width, 1.1, 0.3, 3);
      desc.height = num(item.height, 1.5, 0.3, 3);
    }
    if (kind === 'particles') {
      desc.count = Math.round(num(item.count, 40, 8, 120));
      desc.particleSize = num(item.particleSize, 0.05, 0.01, 0.18);
      desc.spread = num(item.spread, 1.6, 0.2, 4);
      desc.speed = num(item.speed, 1, 0.1, 4);
      desc.particleKind = enumStr(item.particleKind, SCENE_PARTICLE_KINDS, 'dust');
    }
    return desc;
  });

  const animations: SceneAnimDesc[] = Array.isArray(data.animations)
    ? data.animations.flatMap((raw): SceneAnimDesc[] => {
        if (!raw || typeof raw !== 'object') return [];
        const anim = raw as Partial<SceneAnimDesc>;
        if (!seen.has(String(anim.id))) return [];
        const type = enumStr(anim.type, ANIM_KINDS, 'float');
        if (type === 'keyframes') {
          const frames = keyframes(anim.frames);
          if (frames.length < 2) return [];
          return [{ id: String(anim.id), type, frames }];
        }
        return [{
          id: String(anim.id),
          type,
          axis: anim.axis === 'x' || anim.axis === 'z' ? anim.axis : 'y',
          amplitude: num(anim.amplitude, 0.08, 0, 1),
          speed: num(anim.speed, 1, 0.1, 8),
        }];
      }).slice(0, MAX_SCENE_ANIMATIONS)
    : [];

  const edits: SceneFixedEdit[] = [];
  const editSeen = new Set<FixedStyleTarget>();
  if (Array.isArray(data.edits)) {
    for (const raw of data.edits) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Partial<SceneFixedEdit>;
      const target = typeof item.id === 'string'
        ? FIXED_STYLE_TARGETS.find((value) => value === item.id)
        : undefined;
      if (!target || editSeen.has(target)) continue;
      const edit: SceneFixedEdit = { id: target };
      if (typeof item.color === 'string' && HEX_COLOR.test(item.color)) edit.color = item.color;
      if (item.opacity !== undefined) edit.opacity = num(item.opacity, 1, 0.1, 1);
      if (item.open !== undefined) edit.open = num(item.open, 0, 0, 1);
      if (edit.color === undefined && edit.opacity === undefined && edit.open === undefined) continue;
      edits.push(edit);
      editSeen.add(target);
    }
  }

  const lamps: SceneLampEdit[] = [];
  const lampSeen = new Set<LampTarget>();
  if (Array.isArray(data.lamps)) {
    for (const raw of data.lamps) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Partial<SceneLampEdit>;
      const target = typeof item.id === 'string'
        ? LAMP_TARGETS.find((value) => value === item.id)
        : undefined;
      if (!target || lampSeen.has(target)) continue;
      const lamp: SceneLampEdit = { id: target };
      if (typeof item.color === 'string' && HEX_COLOR.test(item.color)) lamp.color = item.color;
      if (item.intensity !== undefined) lamp.intensity = num(item.intensity, 1, 0, 2);
      // 灯罩/发光方式/灯泡质感只有主灯有对应几何，写别的灯上会被忽略
      if (target === 'ceiling') {
        const beam = enumOpt(item.beam, LAMP_BEAMS);
        if (beam) lamp.beam = beam;
        const shape = enumOpt(item.shape, LAMP_SHAPES);
        if (shape) lamp.shape = shape;
        const material = enumOpt(item.material, LAMP_MATERIALS);
        if (material) lamp.material = material;
      }
      if (lamp.color === undefined && lamp.intensity === undefined && lamp.beam === undefined && lamp.shape === undefined && lamp.material === undefined) continue;
      lamps.push(lamp);
      lampSeen.add(target);
    }
  }

  const draw = Math.min(MAX_SCENE_DRAW, objects.reduce((sum, item) => sum + (item.draw ?? 0), 0));
  return { source, note, objects, animations, edits, lamps, draw, mood, createdAt: new Date().toISOString() };
}

/** 生成代码进入 Worker 前的静态检查；拦不住所有越狱，但足以挡住低级错误。 */
export function assertSceneCode(code: string): void {
  if (typeof code !== 'string' || !code.trim()) throw new Error('没有代码可以执行。');
  if (code.length > MAX_SCENE_CODE_CHARS) throw new Error(`代码太长，最多 ${MAX_SCENE_CODE_CHARS} 字符。`);
  const banned = /\b(eval|Function|constructor|importScripts|fetch|XMLHttpRequest|WebSocket|localStorage|indexedDB|process|require|globalThis|self|window|document)\b/;
  if (banned.test(code)) throw new Error('代码里用了沙箱禁止的 API。');
}
