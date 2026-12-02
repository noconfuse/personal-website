/** P-9 生成的场景补丁描述符：主线程和 Worker 共用的类型与校验。 */

export type Vec3 = [number, number, number];

export type SceneObjectKind = 'text3d' | 'box' | 'sphere' | 'torus' | 'light';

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
  intensity?: number;
  /** 这个物件每小时额外耗电，0.1 ~ 1.2 */
  draw?: number;
};

export type SceneAnimKind = 'float' | 'spin' | 'pulse' | 'flicker';

export type SceneAnimDesc = {
  id: string;
  type: SceneAnimKind;
  axis?: 'x' | 'y' | 'z';
  amplitude?: number;
  speed?: number;
};

export type SceneRunResult = {
  source: string;
  note: string;
  objects: SceneObjectDesc[];
  animations: SceneAnimDesc[];
  draw: number;
  createdAt: string;
};

export const MAX_SCENE_CODE_CHARS = 8000;
export const MAX_SCENE_OBJECTS = 60;
export const MAX_SCENE_DRAW = 4;

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,48}$/;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function num(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function vec3(value: unknown, fallback: Vec3, min: number, max: number): Vec3 {
  if (!Array.isArray(value) || value.length !== 3) return fallback;
  return [num(value[0], fallback[0], min, max), num(value[1], fallback[1], min, max), num(value[2], fallback[2], min, max)];
}

/** 主线程校验：Worker 里出来的东西一律当作不可信输入。 */
export function validateSceneResult(input: unknown, source: string, note = ''): SceneRunResult {
  if (!input || typeof input !== 'object') throw new Error('场景代码没有产出任何对象。');
  const data = input as { objects?: unknown; animations?: unknown };
  if (!Array.isArray(data.objects)) throw new Error('场景代码必须调用 room.add() 添加物件。');
  if (data.objects.length === 0) throw new Error('场景代码没有添加任何物件。');
  if (data.objects.length > MAX_SCENE_OBJECTS) throw new Error(`物件太多，最多 ${MAX_SCENE_OBJECTS} 个。`);

  const seen = new Set<string>();
  const objects: SceneObjectDesc[] = data.objects.map((raw, index) => {
    if (!raw || typeof raw !== 'object') throw new Error(`第 ${index + 1} 个物件格式不对。`);
    const item = raw as Partial<SceneObjectDesc>;
    const id = typeof item.id === 'string' && ID_PATTERN.test(item.id) ? item.id : `obj-${index + 1}`;
    if (seen.has(id)) throw new Error(`物件 id 重复：${id}`);
    seen.add(id);
    const kind = item.kind;
    if (kind !== 'text3d' && kind !== 'box' && kind !== 'sphere' && kind !== 'torus' && kind !== 'light') {
      throw new Error(`不支持的物件类型：${String(kind)}`);
    }
    const color = typeof item.color === 'string' && HEX_COLOR.test(item.color) ? item.color : '#8fd8ff';
    const desc: SceneObjectDesc = {
      id,
      kind,
      color,
      position: vec3(item.position, [0, 1.4, -2], -3, 3),
      rotation: vec3(item.rotation, [0, 0, 0], -Math.PI * 2, Math.PI * 2),
      scale: typeof item.scale === 'number'
        ? num(item.scale, 1, 0.2, 3)
        : vec3(item.scale, [1, 1, 1], 0.2, 3),
      draw: num(item.draw, kind === 'light' ? 0.5 : 0.2, 0, 1.2),
    };
    if (kind === 'text3d') {
      desc.text = String(item.text ?? '').slice(0, 24);
      desc.size = num(item.size, 0.5, 0.15, 1.2);
      desc.glow = num(item.glow, 1, 0.2, 3);
      if (!desc.text.trim()) throw new Error('霓虹文字不能为空。');
    }
    if (kind === 'box') {
      desc.width = num(item.width, 0.4, 0.05, 2);
      desc.height = num(item.height, 0.4, 0.05, 2);
      desc.depth = num(item.depth, 0.1, 0.05, 2);
    }
    if (kind === 'sphere' || kind === 'torus') {
      desc.radius = num(item.radius, 0.3, 0.05, 1.5);
      if (kind === 'torus') desc.tube = num(item.tube, 0.05, 0.01, 0.3);
    }
    if (kind === 'light') {
      desc.intensity = num(item.intensity, 1, 0.1, 4);
    }
    return desc;
  });

  const animations: SceneAnimDesc[] = Array.isArray(data.animations)
    ? data.animations.filter((item): item is SceneAnimDesc => {
        if (!item || typeof item !== 'object') return false;
        const anim = item as Partial<SceneAnimDesc>;
        return seen.has(String(anim.id))
          && (anim.type === 'float' || anim.type === 'spin' || anim.type === 'pulse' || anim.type === 'flicker');
      }).slice(0, 20).map((item) => ({
        id: String(item.id),
        type: item.type,
        axis: item.axis === 'x' || item.axis === 'z' ? item.axis : 'y',
        amplitude: num(item.amplitude, 0.08, 0, 1),
        speed: num(item.speed, 1, 0.1, 8),
      }))
    : [];

  const draw = Math.min(MAX_SCENE_DRAW, objects.reduce((sum, item) => sum + (item.draw ?? 0), 0));
  return { source, note, objects, animations, draw, createdAt: new Date().toISOString() };
}

/** 生成代码进入 Worker 前的静态检查；拦不住所有越狱，但足以挡住低级错误。 */
export function assertSceneCode(code: string): void {
  if (typeof code !== 'string' || !code.trim()) throw new Error('没有代码可以执行。');
  if (code.length > MAX_SCENE_CODE_CHARS) throw new Error(`代码太长，最多 ${MAX_SCENE_CODE_CHARS} 字符。`);
  const banned = /\b(eval|Function|constructor|importScripts|fetch|XMLHttpRequest|WebSocket|localStorage|indexedDB|process|require|globalThis|self|window|document)\b/;
  if (banned.test(code)) throw new Error('代码里用了沙箱禁止的 API。');
}
