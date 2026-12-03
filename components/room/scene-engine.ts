/**
 * 场景补丁执行引擎：Worker 与服务端预检共用同一套逻辑。
 *
 * 只处理数据（物件描述符 / 动画 / 氛围），不碰 THREE/DOM。
 * 浏览器里由 Worker 跑；服务端在同一条 SSE 流里预跑一遍，用来判断
 * P-9 的代码到底成没成功——成功才让它说「改好了」，失败则打回重试。
 */
import {
  FIXED_STYLE_TARGETS, LAMP_BEAMS, LAMP_MATERIALS, LAMP_SHAPES, LAMP_TARGETS,
  OBJECT_KINDS, SCENE_MATERIALS, SCENE_MOODS, SCENE_PARTICLE_KINDS, SCENE_POSTER_STYLES,
  type FixedStyleTarget, type LampTarget, type SceneAnimDesc, type SceneFixedEdit, type SceneLampEdit,
  type SceneMaterial, type SceneMood, type SceneObjectDesc, type SceneObjectKind, type ScenePosterStyle, type Vec3,
} from './scene-descriptors';

export type SceneBase = {
  objects: SceneObjectDesc[];
  animations?: SceneAnimDesc[];
  edits?: SceneFixedEdit[];
  lamps?: SceneLampEdit[];
  mood?: SceneMood;
} | null;

export type SceneExecResult = {
  objects: SceneObjectDesc[];
  animations: SceneAnimDesc[];
  edits: SceneFixedEdit[];
  lamps: SceneLampEdit[];
  mood: SceneMood;
  ops: number;
};

function position(opts: Record<string, unknown>): Vec3 {
  const value = opts.position;
  if (Array.isArray(value) && value.length === 3) {
    return [Number(value[0]) || 0, Number(value[1]) || 0, Number(value[2]) || 0];
  }
  return [0, 1.4, -2];
}

function defaultDraw(kind: SceneObjectKind): number {
  if (kind === 'spot') return 0.6;
  if (kind === 'light') return 0.5;
  if (kind === 'particles') return 0.5;
  if (kind === 'text3d' || kind === 'poster') return 0.4;
  return 0.2;
}

function enumOpt<T extends string>(value: unknown, values: readonly T[]): T | undefined {
  return typeof value === 'string' && (values as readonly string[]).includes(value.toLowerCase())
    ? value.toLowerCase() as T
    : undefined;
}

function make(kind: SceneObjectKind, opts: Record<string, unknown>, nextId: (prefix: string) => string): SceneObjectDesc {
  const id = typeof opts.id === 'string' && opts.id ? opts.id : nextId(kind);
  const desc: SceneObjectDesc = {
    id,
    kind,
    position: position(opts),
    color: typeof opts.color === 'string' ? opts.color : '#8fd8ff',
    draw: opts.draw === undefined ? defaultDraw(kind) : Number(opts.draw) || 0,
  };
  if (Array.isArray(opts.rotation) && opts.rotation.length === 3) {
    desc.rotation = [Number(opts.rotation[0]) || 0, Number(opts.rotation[1]) || 0, Number(opts.rotation[2]) || 0];
  }
  if (opts.scale !== undefined) desc.scale = opts.scale as SceneObjectDesc['scale'];
  const material = enumOpt(opts.material, SCENE_MATERIALS);
  if (material) desc.material = material as SceneMaterial;
  if (opts.opacity !== undefined) desc.opacity = Number(opts.opacity);
  if (opts.emissive !== undefined) desc.emissive = Number(opts.emissive);

  if (kind === 'text3d') {
    desc.text = String(opts.text ?? '');
    desc.size = Number(opts.size) || 0.5;
    desc.glow = Number(opts.glow) || 1;
  }
  if (kind === 'box' || kind === 'plane') {
    desc.width = Number(opts.width) || (kind === 'plane' ? 1 : 0.4);
    desc.height = Number(opts.height) || (kind === 'plane' ? 1 : 0.4);
    desc.depth = Number(opts.depth) || 0.1;
  }
  if (kind === 'sphere' || kind === 'torus' || kind === 'crystal') {
    desc.radius = Number(opts.radius) || 0.3;
    if (kind === 'torus') desc.tube = Number(opts.tube) || 0.05;
  }
  if (kind === 'cylinder' || kind === 'cone') {
    desc.radiusTop = Number(opts.radiusTop) || (kind === 'cone' ? 0.02 : 0.24);
    desc.radiusBottom = Number(opts.radiusBottom) || 0.24;
    desc.height = Number(opts.height) || 0.6;
    desc.segments = Math.round(Number(opts.segments) || 16);
  }
  if (kind === 'light') desc.intensity = Number(opts.intensity) || 1;
  if (kind === 'spot') {
    desc.target = Array.isArray(opts.target) && opts.target.length === 3
      ? [Number(opts.target[0]) || 0, Number(opts.target[1]) || 0, Number(opts.target[2]) || 0]
      : [0, 0.4, -2];
    desc.angle = Number(opts.angle) || 0.38;
    desc.distance = Number(opts.distance) || 5;
    desc.intensity = Number(opts.intensity) || 8;
  }
  if (kind === 'poster') {
    desc.title = String(opts.title ?? '');
    desc.body = String(opts.body ?? '');
    desc.footer = String(opts.footer ?? '');
    const style = enumOpt(opts.style, SCENE_POSTER_STYLES);
    desc.style = (style ?? 'poster') as ScenePosterStyle;
    desc.bg = typeof opts.bg === 'string' ? opts.bg : '#101014';
    desc.fg = typeof opts.fg === 'string' ? opts.fg : '#f2e9d0';
    desc.width = Number(opts.width) || 1.1;
    desc.height = Number(opts.height) || 1.5;
  }
  if (kind === 'particles') {
    desc.count = Math.round(Number(opts.count) || 40);
    desc.particleSize = Number(opts.particleSize) || 0.05;
    desc.spread = Number(opts.spread) || 1.6;
    desc.speed = Number(opts.speed) || 1;
    const particleKind = enumOpt(opts.particleKind, SCENE_PARTICLE_KINDS);
    desc.particleKind = particleKind ?? 'dust';
  }
  return desc;
}

function mergeOpts(opts: unknown, extra?: unknown): Record<string, unknown> {
  const base = opts && typeof opts === 'object' ? { ...(opts as Record<string, unknown>) } : {};
  if (extra && typeof extra === 'object') Object.assign(base, extra as Record<string, unknown>);
  return base;
}

const SHAPE_KINDS = [
  'box', 'sphere', 'torus', 'cylinder', 'cone',
  'crystal', 'plane', 'poster', 'particles', 'light', 'spot',
] as const satisfies readonly SceneObjectKind[];

/** 执行一段补丁，返回新布局。任何异常都向上抛，由调用方决定怎么反馈。 */
export function executeScenePatch(code: string, base: SceneBase): SceneExecResult {
  const objects: SceneObjectDesc[] = [];
  const animations: SceneAnimDesc[] = [];
  const edits: SceneFixedEdit[] = (base?.edits ?? []).map((item) => ({ ...item }));
  const lamps: SceneLampEdit[] = (base?.lamps ?? []).map((item) => ({ ...item }));
  let seq = 0;
  let ops = 0;
  let mood: SceneMood = base?.mood ?? 'default';

  if (base) {
    objects.push(...base.objects);
    animations.push(...(base.animations ?? []));
    const used = [...objects, ...animations]
      .map((item) => /-(\d+)$/.exec(item.id))
      .filter((match): match is RegExpExecArray => Boolean(match))
      .map((match) => Number(match[1]));
    seq = used.length ? Math.max(...used) : 0;
  }

  const nextId = (prefix: string) => `${prefix}-${++seq}`;
  const factory = (kind: SceneObjectKind) => (opts: unknown, extra?: unknown) => make(kind, mergeOpts(opts, extra), nextId);

  const normalizeAdded = (value: unknown): SceneObjectDesc => {
    if (!value || typeof value !== 'object') throw new Error('room.add() 收到的物件格式不对。');
    const raw = value as Record<string, unknown>;
    const candidate = [raw.kind, raw.shape, raw.type]
      .find((item): item is string => typeof item === 'string' && OBJECT_KINDS.includes(item.toLowerCase() as SceneObjectKind));
    if (!candidate) return make('box', raw, nextId);
    if (raw.kind && OBJECT_KINDS.includes(String(raw.kind).toLowerCase() as SceneObjectKind)) {
      return raw as unknown as SceneObjectDesc;
    }
    return make(candidate.toLowerCase() as SceneObjectKind, raw, nextId);
  };

  const add = (value: unknown): SceneObjectDesc => {
    const desc = normalizeAdded(value);
    const index = objects.findIndex((item) => item.id === desc.id);
    if (index >= 0) objects[index] = desc;
    else objects.push(desc);
    ops += 1;
    return desc;
  };
  const remove = (target: SceneObjectDesc | string): string => {
    const id = typeof target === 'string' ? target : target?.id;
    if (!id) return '';
    const before = objects.length;
    for (let i = objects.length - 1; i >= 0; i -= 1) {
      if (objects[i].id === id) objects.splice(i, 1);
    }
    for (let i = animations.length - 1; i >= 0; i -= 1) {
      if (animations[i].id === id) animations.splice(i, 1);
    }
    if (objects.length !== before) ops += 1;
    return id;
  };
  const animate = (target: SceneObjectDesc | string, spec: Omit<SceneAnimDesc, 'id'> & { id?: string }): string => {
    const id = typeof target === 'string' ? target : target?.id;
    if (!id) return '';
    const next = { ...spec, id };
    const index = animations.findIndex((item) => item.id === id);
    if (index >= 0) animations[index] = next;
    else animations.push(next);
    ops += 1;
    return id;
  };
  const setMood = (name: unknown): SceneMood => {
    const key = typeof name === 'string' ? name.toLowerCase() : '';
    const next = (SCENE_MOODS as readonly string[]).includes(key) ? key as SceneMood : 'default';
    if (next !== mood) { mood = next; ops += 1; }
    return mood;
  };

  const resolveFixedTarget = (value: unknown): FixedStyleTarget => {
    const key = typeof value === 'string' ? value.toLowerCase() : '';
    const target = FIXED_STYLE_TARGETS.find((item) => item === key);
    if (!target) throw new Error(`不支持的固定结构：${String(value)}。可用：${FIXED_STYLE_TARGETS.join('/')}`);
    return target;
  };
  const styleFixed = (target: unknown, props: unknown): string => {
    const id = resolveFixedTarget(target);
    const raw = props && typeof props === 'object' ? props as Record<string, unknown> : {};
    const index = edits.findIndex((item) => item.id === id);
    const next: SceneFixedEdit = index >= 0 ? { ...edits[index] } : { id };
    if (raw.color !== undefined) {
      if (typeof raw.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(raw.color)) {
        throw new Error('固定结构的颜色要用 #rrggbb。');
      }
      next.color = raw.color;
    }
    if (raw.opacity !== undefined) {
      if (id !== 'window') throw new Error('只有 window 能改玻璃透明度。');
      const value = Number(raw.opacity);
      if (!Number.isFinite(value)) throw new Error('window 的透明度要是 0.1 ~ 1 的数字。');
      next.opacity = Math.min(1, Math.max(0.1, value));
    }
    if (raw.open !== undefined) {
      if (id !== 'window') throw new Error('只有 window 能开关。');
      const value = Number(raw.open);
      if (!Number.isFinite(value)) throw new Error('window 的开合度要是 0 ~ 1 的数字。');
      next.open = Math.min(1, Math.max(0, value));
    }
    if (index >= 0) edits[index] = next;
    else edits.push(next);
    ops += 1;
    return id;
  };
  const resetFixed = (target: unknown): string => {
    const id = resolveFixedTarget(target);
    const index = edits.findIndex((item) => item.id === id);
    if (index < 0) return id;
    edits.splice(index, 1);
    ops += 1;
    return id;
  };

  const resolveLampTarget = (value: unknown): LampTarget => {
    const key = typeof value === 'string' ? value.toLowerCase() : '';
    const target = LAMP_TARGETS.find((item) => item === key);
    if (!target) throw new Error(`不支持的灯具：${String(value)}。可用：${LAMP_TARGETS.join('/')}`);
    return target;
  };
  const setLamp = (target: unknown, props: unknown): string => {
    const id = resolveLampTarget(target);
    const raw = props && typeof props === 'object' ? props as Record<string, unknown> : {};
    const index = lamps.findIndex((item) => item.id === id);
    const next: SceneLampEdit = index >= 0 ? { ...lamps[index] } : { id };
    if (raw.color !== undefined) {
      if (typeof raw.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(raw.color)) {
        throw new Error('灯的颜色要用 #rrggbb。');
      }
      next.color = raw.color;
    }
    if (raw.intensity !== undefined) {
      const value = Number(raw.intensity);
      if (!Number.isFinite(value)) throw new Error('灯的亮度倍率要是 0 ~ 2 的数字。');
      next.intensity = Math.min(2, Math.max(0, value));
    }
    if (id === 'ceiling') {
      const beam = enumOpt(raw.beam, LAMP_BEAMS);
      if (beam) next.beam = beam;
      const shape = enumOpt(raw.shape, LAMP_SHAPES);
      if (shape) next.shape = shape;
      const material = enumOpt(raw.material, LAMP_MATERIALS);
      if (material) next.material = material;
    }
    if (index >= 0) lamps[index] = next;
    else lamps.push(next);
    ops += 1;
    return id;
  };
  const resetLamp = (target: unknown): string => {
    const id = resolveLampTarget(target);
    const index = lamps.findIndex((item) => item.id === id);
    if (index < 0) return id;
    lamps.splice(index, 1);
    ops += 1;
    return id;
  };

  const shapeApi = {} as Record<typeof SHAPE_KINDS[number], (opts: unknown, extra?: unknown) => SceneObjectDesc>;
  for (const kind of SHAPE_KINDS) shapeApi[kind] = factory(kind);

  const room = Object.freeze({
    text3d: (text: string, opts?: unknown, extra?: unknown) => factory('text3d')({ ...mergeOpts(opts, extra), text }),
    ...shapeApi,
    keyframes: (target: SceneObjectDesc | string, frames: SceneAnimDesc['frames']) => animate(target, { type: 'keyframes', frames }),
    mood: setMood,
    style: styleFixed,
    resetStyle: resetFixed,
    lamp: setLamp,
    resetLamp,
    add,
    remove,
    animate,
  });

  // 与浏览器 Worker 一致：屏蔽一切外部能力，只把受限的 room 暴露给模型代码
  const run = new Function(
    'room', 'window', 'document', 'fetch', 'XMLHttpRequest', 'WebSocket',
    'localStorage', 'indexedDB', 'importScripts', 'process', 'require', 'globalThis', 'self',
    `"use strict";\n${code}`,
  );
  run(room, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined);

  return { objects: [...objects], animations: [...animations], edits: [...edits], lamps: [...lamps], mood, ops };
}
