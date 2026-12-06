/**
 * 场景补丁执行引擎：Worker 与服务端预检共用同一套逻辑。
 *
 * 只处理数据（物件描述符 / 动画 / 节点编辑 / 氛围），不碰 THREE/DOM。
 * 浏览器里由 Worker 跑；服务端在同一条 SSE 流里预跑一遍，用来判断
 * P-9 的代码到底成没成功——成功才让它说「改好了」，失败则打回重试。
 *
 * 房间里所有能改的东西（墙窗门、灯、机器人、家具、新物件）都走同一套
 * room.set / room.list / room.reset；不再为每一类开专用 API。
 */
import { solvePlacement, footprintOf, type PlacementIntent, type PlacedObject, type SpotWord } from '../../lib/placement-solver';
import { findPart, type Triple } from '../../lib/scene-manifest';
import {
  SCENE_MATERIALS, SCENE_MOODS, SCENE_NODES, SCENE_PARTS, SCENE_PARTICLE_KINDS, SCENE_POSTER_STYLES,
  OBJECT_KINDS,
  isScenePartId, normalizeNodeEdit, normalizeHexColor, sceneNode, scenePart,
  type SceneAnimDesc, type SceneMaterial, type SceneMood, type SceneNodeEdit,
  type SceneObjectDesc, type SceneObjectKind, type ScenePosterStyle, type Vec3,
} from './scene-descriptors';

export type SceneBase = {
  objects: SceneObjectDesc[];
  animations?: SceneAnimDesc[];
  /** 统一的节点编辑表；旧存档由调用方迁移成 nodes 再传入 */
  nodes?: SceneNodeEdit[];
  mood?: SceneMood;
} | null;

export type SceneExecResult = {
  objects: SceneObjectDesc[];
  animations: SceneAnimDesc[];
  nodes: SceneNodeEdit[];
  mood: SceneMood;
  ops: number;
};

/**
 * 已经造出来、但还没定位置的物件。
 * 模型常写成 room.add(room.cone({...}), {on:'desk.top'})——
 * 形状先造、位置在 add 时给，这中间必须允许「待定」。
 */
const PENDING_POSITION = new WeakSet<SceneObjectDesc>();

const SPOT_WORDS: readonly SpotWord[] = ['left', 'right', 'center', 'front', 'back'];

function spotWord(value: unknown): SpotWord | undefined {
  return typeof value === 'string' && (SPOT_WORDS as readonly string[]).includes(value.toLowerCase())
    ? value.toLowerCase() as SpotWord
    : undefined;
}

function pair(value: unknown): [number, number] | undefined {
  return Array.isArray(value) && value.length === 2
    ? [Number(value[0]) || 0, Number(value[1]) || 0]
    : undefined;
}

/**
 * 从物件参数里认出「放哪」。四种写法，模型说意图就行，不用算世界坐标：
 *   {on:'desk.top', at:'left'}      放到某个面上
 *   {in:'chest.inside'}             塞进某个内腔
 *   {above:'computer', height:0.25} 浮在某物正上方
 *   {dir:'front-left', distance:1.2} 房间里的某个方位
 */
function placementIntent(opts: Record<string, unknown>): PlacementIntent | null {
  if (typeof opts.near === 'string') {
    const side = enumOpt(opts.side, ['front', 'left', 'right', 'back'] as const);
    return {
      near: opts.near,
      side,
      distance: opts.distance === undefined ? undefined : Number(opts.distance),
      height: opts.height === 'eye' || opts.height === 'ceiling' ? opts.height : 'floor',
    };
  }
  if (typeof opts.on === 'string') {
    return { on: opts.on, at: spotWord(opts.at), offset: pair(opts.offset), gap: Number(opts.gap) || undefined };
  }
  if (typeof opts.in === 'string') {
    return { in: opts.in, at: spotWord(opts.at), offset: pair(opts.offset) };
  }
  if (typeof opts.above === 'string') {
    return {
      above: opts.above,
      height: opts.height === undefined ? undefined : Number(opts.height),
      offset: pair(opts.offset),
    };
  }
  if (typeof opts.dir === 'string') {
    const h = opts.height;
    return {
      dir: opts.dir,
      distance: opts.distance === undefined ? undefined : Number(opts.distance),
      height: h === 'eye' || h === 'ceiling' ? h : 'floor',
    };
  }
  return null;
}

function defaultDraw(kind: SceneObjectKind): number {
  if (kind === 'group') return 0;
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

function make(
  kind: SceneObjectKind,
  opts: Record<string, unknown>,
  nextId: (prefix: string) => string,
  placed: PlacedObject[],
  anchors: Map<string, IntentAnchor>,
): SceneObjectDesc {
  const id = typeof opts.id === 'string' && opts.id ? opts.id : nextId(kind);
  const desc: SceneObjectDesc = {
    id,
    kind,
    // 位置先占位，尺寸填完后由 resolvePosition 定：意图优先，显式坐标兜底
    position: [0, 0, 0],
    color: typeof opts.color === 'string' ? opts.color : '#8fd8ff',
    draw: opts.draw === undefined ? defaultDraw(kind) : Number(opts.draw) || 0,
  };
  if (Array.isArray(opts.rotation) && opts.rotation.length === 3) {
    desc.rotation = [Number(opts.rotation[0]) || 0, Number(opts.rotation[1]) || 0, Number(opts.rotation[2]) || 0];
  }
  if (opts.scale !== undefined) desc.scale = opts.scale as SceneObjectDesc['scale'];
  // attach 交给 validateSceneResult 按节点总表校验；这里先原样带上
  if (typeof opts.attach === 'string') desc.attach = opts.attach;
  const material = enumOpt(opts.material, SCENE_MATERIALS);
  if (material) desc.material = material as SceneMaterial;
  if (opts.opacity !== undefined) desc.opacity = Number(opts.opacity);
  if (opts.emissive !== undefined) desc.emissive = Number(opts.emissive);

  if (kind === 'text3d') {
    desc.text = String(opts.text ?? '');
    desc.size = Number(opts.size) || 0.5;
    desc.glow = Number(opts.glow) || 1;
  }
  if (kind === 'group') {
    // 组的尺寸只用来占位和放置求解；真实体积由零件决定
    const side = Number(opts.size) || 0.3;
    desc.width = Number(opts.width) || side;
    desc.height = Number(opts.height) || side;
    desc.depth = Number(opts.depth) || side;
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
    // 海报尺寸一律按米算，但模型十有八九按像素写（512×640）。
    // 原样收下就是一块 512 米宽的面，求解器判定「放不下」，整段补丁直接失败。
    // 超过 10 的一律当像素，按 1000px = 1m 折算，再夹在墙体放得下的范围里。
    const toMetres = (value: unknown, fallback: number): number => {
      const raw = Number(value);
      if (!Number.isFinite(raw) || raw <= 0) return fallback;
      const metres = raw > 10 ? raw / 1000 : raw;
      return Number(Math.min(3, Math.max(0.2, metres)).toFixed(2));
    };
    desc.width = toMetres(opts.width, 1.1);
    desc.height = toMetres(opts.height, 1.5);
  }
  if (kind === 'particles') {
    desc.count = Math.round(Number(opts.count) || 40);
    desc.particleSize = Number(opts.particleSize) || 0.05;
    desc.spread = Number(opts.spread) || 1.6;
    desc.speed = Number(opts.speed) || 1;
    const particleKind = enumOpt(opts.particleKind, SCENE_PARTICLE_KINDS);
    desc.particleKind = particleKind ?? 'dust';
  }
  if (!resolvePosition(desc, opts, placed, anchors)) {
    // 粒子、灯、聚光灯是氛围效果，不占地方，也不需要「放在哪里」。
    // 之前它们和实体一样被推进 PENDING_POSITION，模型不写 on/dir 就整段补丁失败，
    // 还得重试一趟——玩家听到的「雪尘没摆好」就是这么来的。
    // 写了意图仍然走求解器；只有什么都没写时给房间级默认位置。
    if (kind === 'particles' || kind === 'light' || kind === 'spot') {
      desc.position = kind === 'particles' ? [0, 1.4, -2] : [0, 2.2, -2];
    } else {
      PENDING_POSITION.add(desc);
    }
  }
  return desc;
}

/**
 * 定位置。意图交给求解器；没意图就只认显式 position；
 * 两者都没有就标记待定——真正的报错推到 room.add 那一刻，
 * 这样 room.add(形状, {on:'desk.top'}) 和 room.add(形状) 都能区分开。
 * 绝不静默落到某个默认坐标：之前模型不写 position 时全落到 [0,1.4,-2]，
 * 就是那棵穿进显示器的树。
 */
/**
 * 同时给了意图和 position 的写法：position 当**相对落点的偏移**，不当绝对坐标。
 *
 * 模型经常把一棵树写成七个零件，每个都带 {dir:'front-left', position:[0,0.85,0]}。
 * 以前意图优先、position 被直接丢掉，七个零件全叠在同一个点上——
 * 玩家看到的就是「树变成一根柱子」。这里改成：dir 先算出地面点，
 * position 再从那儿往上/往旁边偏，形状就对了。
 */
function offsetOf(opts: Record<string, unknown>): Triple | null {
  const raw = opts.position;
  return Array.isArray(raw) && raw.length === 3
    ? [Number(raw[0]) || 0, Number(raw[1]) || 0, Number(raw[2]) || 0]
    : null;
}

/** 同一组意图的零件共用的基准：贴面点 + 上一件的中心高度 */
type IntentAnchor = { base: Triple; centerY: number };

/**
 * 基准点的分组键：只看「往哪放、多远」，不看高度。
 * 同一批零件常常分别写 height:'floor' 和 height:'eye'（树干落地、星星到眼睛高度），
 * 它们必须共用一个水平位置，否则竖着堆的东西就会散开。
 */
function anchorKey(intent: PlacementIntent): string {
  if ('dir' in intent) return `dir:${intent.dir}:${intent.distance ?? 2.8}`;
  // near 也要成组：树干/树身/星星写同一个 near，水平落点必须共用一根轴
  if ('near' in intent) return `near:${intent.near}:${intent.side ?? 'front'}:${intent.distance ?? ''}`;
  return JSON.stringify(intent);
}

/**
 * 支撑面上的物件，position 是几何中心；求解器给的是贴面点，所以要抬半个身高。
 * 组、挂面（mount）、容器、above 给的已经是最终位置，不用抬。
 */
function needsLift(intent: PlacementIntent): boolean {
  if ('dir' in intent) return true;
  // near 落到地面或某个支撑面，和 dir 一样求解器给的是底面锚点，要抬半个身高
  if ('near' in intent) return true;
  if ('on' in intent) return findPart(intent.on)?.kind === 'support';
  return false;
}

function place(
  desc: SceneObjectDesc,
  intent: PlacementIntent,
  opts: Record<string, unknown>,
  placed: PlacedObject[],
  anchors: Map<string, IntentAnchor>,
): void {
  const offset = offsetOf(opts);
  const key = anchorKey(intent);
  const fp = footprintOf(desc);
  const lift = needsLift(intent) ? fp.h / 2 : 0;
  const dirName = (intent as { dir?: string }).dir;

  // 这一批已经有落点了：水平位置照抄它，竖直位置按自己这一刻的高度重算。
  // 树是「树干落地 + 树身往上堆 + 星星到眼睛高度」拼的，各件高度不同但必须同一根轴。
  const known = anchors.get(key);
  let soloBase: Triple | null = null;
  if (known) {
    try {
      // 空障碍跑一遍，只为拿到这个 height 对应的贴面高度（floor/eye/ceiling）
      soloBase = solvePlacement(intent, fp, [], 'bottom').position;
    } catch {
      // 身后空间不够这类，沿用别人的高度
    }
    const myCenterY = soloBase ? soloBase[1] + lift : known.centerY;
    // 有偏移 = 明确是拼装零件；中心高度和上一件不同 = 在往上堆。
    // 两者都不是（比如两个等高的箱子都落地）才当成独立物件，正常避让。
    const stacking = offset ? true : Math.abs(myCenterY - known.centerY) > 0.02;
    if (stacking) {
      const baseY = soloBase ? soloBase[1] : known.base[1];
      desc.position = offset
        ? [known.base[0] + offset[0], baseY + offset[1], known.base[2] + offset[2]]
        : [known.base[0], baseY + lift, known.base[2]];
      if (desc.placedAt === undefined) desc.placedAt = dirName ?? '';
      return;
    }
  }

  // 一律按「底面锚点」求解：anchors 里存的永远是贴面的那一点，
  // 后来带偏移的零件才能从地面/桌面一致地起算。
  const solved = solvePlacement(intent, fp, placed, 'bottom');
  anchors.set(key, { base: solved.position, centerY: (soloBase ?? solved.position)[1] + lift });
  const base = solved.position;
  if (offset) {
    desc.position = [base[0] + offset[0], base[1] + offset[1], base[2] + offset[2]];
  } else if (desc.kind === 'group' || !needsLift(intent)) {
    // 组、挂面、容器、above：position 本身就是它该在的位置
    desc.position = base;
  } else {
    desc.position = [base[0], base[1] + fp.h / 2, base[2]];
  }
  if (solved.parent) desc.parent = solved.parent;
  desc.placedAt = solved.at;
  if (solved.moved) desc.moved = true;
}

function resolvePosition(
  desc: SceneObjectDesc,
  opts: Record<string, unknown>,
  placed: PlacedObject[],
  anchors: Map<string, IntentAnchor>,
): boolean {
  // 组里的零件：position 是相对父级的局部坐标，不参与落点求解
  if (typeof opts.group === 'string' && opts.group) {
    desc.group = opts.group;
    const offset = opts.offset;
    desc.position = Array.isArray(offset) && offset.length === 3
      ? [Number(offset[0]) || 0, Number(offset[1]) || 0, Number(offset[2]) || 0]
      : [0, 0, 0];
    return true;
  }
  const intent = placementIntent(opts);
  if (intent) {
    place(desc, intent, opts, placed, anchors);
    return true;
  }
  const raw = opts.position;
  if (Array.isArray(raw) && raw.length === 3) {
    desc.position = [Number(raw[0]) || 0, Number(raw[1]) || 0, Number(raw[2]) || 0];
    return true;
  }
  return false;
}

const MISSING_PLACEMENT_HINT =
  '没说放哪。用 on（放到某个面上）、in（塞进内部）、above（某物正上方）或 dir（房间方位），'
  + "例如 {on:'desk.top',at:'left'}、{in:'chest.inside'}、{above:'computer',height:0.25}、{dir:'front-left',distance:1.2}；"
  + '也可以直接写 position:[x,y,z]。';

function mergeOpts(opts: unknown, extra?: unknown): Record<string, unknown> {
  const base = opts && typeof opts === 'object' ? { ...(opts as Record<string, unknown>) } : {};
  if (extra && typeof extra === 'object') Object.assign(base, extra as Record<string, unknown>);
  return base;
}

const SHAPE_KINDS = [
  'box', 'sphere', 'torus', 'cylinder', 'cone',
  'crystal', 'plane', 'poster', 'particles', 'light', 'spot', 'group',
] as const satisfies readonly SceneObjectKind[];

/** 执行一段补丁，返回新布局。任何异常都向上抛，由调用方决定怎么反馈。 */
export function executeScenePatch(code: string, base: SceneBase): SceneExecResult {
  const objects: SceneObjectDesc[] = [];
  const animations: SceneAnimDesc[] = [];
  const nodes: SceneNodeEdit[] = (base?.nodes ?? []).map((item) => ({ ...item }));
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

  /** 当前已放置的物件；求解器拿它避让同一面上的东西。氛围效果不占位，别挡住后面的实体 */
  const placedNow = (): PlacedObject[] => objects
    .filter((item) => item.kind !== 'particles' && item.kind !== 'light' && item.kind !== 'spot')
    .map((item) => ({
    id: item.id,
    parent: item.parent,
    position: item.position,
    ...footprintOf(item),
  }));

  /** 同一组意图的零件共用的落点基准：{dir:'front-left'} 的七个零件要围着同一个点堆 */
  const anchors = new Map<string, IntentAnchor>();
  const nextId = (prefix: string) => `${prefix}-${++seq}`;
  const factory = (kind: SceneObjectKind) => (opts: unknown, extra?: unknown) =>
    make(kind, mergeOpts(opts, extra), nextId, placedNow(), anchors);

  const normalizeAdded = (value: unknown): SceneObjectDesc => {
    if (!value || typeof value !== 'object') throw new Error('room.add() 收到的物件格式不对。');
    const raw = value as Record<string, unknown>;
    const candidate = [raw.kind, raw.shape, raw.type]
      .find((item): item is string => typeof item === 'string' && OBJECT_KINDS.includes(item.toLowerCase() as SceneObjectKind));
    if (!candidate) return make('box', raw, nextId, placedNow(), anchors);
    if (raw.kind && OBJECT_KINDS.includes(String(raw.kind).toLowerCase() as SceneObjectKind)) {
      // 直接传了一份描述符；带着意图却没坐标的，重新走一遍求解
      if (!Array.isArray(raw.position) && placementIntent(raw)) {
        return make(String(raw.kind).toLowerCase() as SceneObjectKind, raw, nextId, placedNow(), anchors);
      }
      return raw as unknown as SceneObjectDesc;
    }
    return make(candidate.toLowerCase() as SceneObjectKind, raw, nextId, placedNow(), anchors);
  };

  const add = (value: unknown, placement?: unknown): SceneObjectDesc => {
    let desc = normalizeAdded(value);
    const opts = placement && typeof placement === 'object' ? placement as Record<string, unknown> : null;
    if (opts && typeof opts.group === 'string' && opts.group) {
      // room.add(零件, {group:组.id, offset:[x,y,z]})：局部坐标，不参与落点求解
      const offset = opts.offset;
      desc = {
        ...desc,
        group: opts.group,
        position: Array.isArray(offset) && offset.length === 3
          ? [Number(offset[0]) || 0, Number(offset[1]) || 0, Number(offset[2]) || 0]
          : [0, 0, 0],
      };
    } else {
      // room.add(形状, {on:'desk.top'})：位置在这一步补上
      const intent = opts ? placementIntent(opts) : null;
      // 只给 id 也是合法的（粒子/灯这类效果没有落点意图），id 照样要生效
      const wantedId = typeof opts?.id === 'string' && opts.id ? opts.id : '';
      if (intent || wantedId) {
        desc = { ...desc };
        if (wantedId) desc.id = wantedId;
        if (intent) place(desc, intent, opts!, placedNow(), anchors);
      } else if (PENDING_POSITION.has(desc)) {
        throw new Error(`「${desc.id}」${MISSING_PLACEMENT_HINT}`);
      }
    }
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

  /**
   * 统一设置：先看是不是自己刚放下的物件，再看房间固定节点。
   * 之前只认 SCENE_NODES，P-9 自己加的树和灯放完就改不动了。
   */
  const setNode = (target: unknown, props: unknown): string => {
    const rawId = typeof target === 'string' ? target.trim() : '';
    const raw = props && typeof props === 'object' ? props as Record<string, unknown> : {};

    const objectIndex = objects.findIndex(
      (item) => item.id === rawId || item.id.toLowerCase() === rawId.toLowerCase(),
    );
    if (objectIndex >= 0) {
      const next: SceneObjectDesc = { ...objects[objectIndex] };
      let changed = false;
      if (raw.color !== undefined) {
        const color = normalizeHexColor(raw.color);
        if (color) { next.color = color; changed = true; }
      }
      if (typeof raw.material === 'string') {
        const material = enumOpt(raw.material, SCENE_MATERIALS);
        if (material) { next.material = material as SceneMaterial; changed = true; }
      }
      if (raw.emissive !== undefined) { next.emissive = Math.min(3, Math.max(0, Number(raw.emissive) || 0)); changed = true; }
      if (raw.opacity !== undefined) { next.opacity = Math.min(1, Math.max(0.15, Number(raw.opacity) || 1)); changed = true; }
      if (raw.scale !== undefined) { next.scale = raw.scale as SceneObjectDesc['scale']; changed = true; }
      if (!changed) {
        throw new Error(`物件 ${next.id} 没收到可改的属性。可用：color / material / emissive / opacity / scale。`);
      }
      objects[objectIndex] = next;
      ops += 1;
      return next.id;
    }

    const id = rawId.toLowerCase();
    // 家具部件先接住：desk.top 这类点号 id 只改桌面，不走整件家具那条路
    if (isScenePartId(id)) {
      const edit = normalizeNodeEdit({ ...raw, id });
      if (!edit) throw new Error(`部件 ${id} 没收到合法属性。部件只能改 color 和 visible；颜色用 #rrggbb。`);
      const index = nodes.findIndex((item) => item.id === id);
      if (index >= 0) nodes[index] = { ...nodes[index], ...edit };
      else nodes.push(edit);
      ops += 1;
      return id;
    }
    const def = sceneNode(id);
    if (!def) {
      throw new Error(
        `不支持的节点：${String(target)}。家具的部件用点号 id，比如 desk.top / bed.mattress；`
        + 'room.list() 能列出全部可改的 id。',
      );
    }
    const merged = { ...raw, id };
    const edit = normalizeNodeEdit(merged);
    if (!edit) throw new Error(`节点 ${id} 没收到合法属性。可用：${def.props.join('/')}；颜色用 #rrggbb。`);
    const index = nodes.findIndex((item) => item.id === id);
    const next: SceneNodeEdit = index >= 0 ? { ...nodes[index], ...edit } : edit;
    if (index >= 0) nodes[index] = next;
    else nodes.push(next);
    ops += 1;
    return id;
  };
  const resetNode = (target: unknown): string => {
    const id = typeof target === 'string' ? target.toLowerCase() : '';
    const def = sceneNode(id) ?? scenePart(id);
    if (!def) throw new Error(`不支持的节点：${String(target)}。`);
    const index = nodes.findIndex((item) => item.id === id);
    if (index < 0) return id;
    nodes.splice(index, 1);
    ops += 1;
    return id;
  };
  /**
   * 只读当前可寻址节点及其编辑状态，给模型/调试用。
   * 家具部件排在它们所属的家具后面，模型能看出 desk.top 是 desk 的一部分。
   */
  const listNodes = () => [
    ...SCENE_NODES.map((node) => {
      const edit = nodes.find((item) => item.id === node.id);
      return { id: node.id, kind: node.kind, props: [...node.props], ...(edit ? { ...edit } : {}) };
    }),
    ...SCENE_PARTS.map((part) => {
      const edit = nodes.find((item) => item.id === part.id);
      return {
        id: part.id, kind: 'part' as const, body: part.body, props: [...part.props],
        ...(edit ? { ...edit } : {}),
      };
    }),
  ];

  const shapeApi = {} as Record<typeof SHAPE_KINDS[number], (opts: unknown, extra?: unknown) => SceneObjectDesc>;
  for (const kind of SHAPE_KINDS) shapeApi[kind] = factory(kind);

  const room = Object.freeze({
    text3d: (text: string, opts?: unknown, extra?: unknown) => factory('text3d')({ ...mergeOpts(opts, extra), text }),
    ...shapeApi,
    /**
     * 组一造出来就进场景：模型习惯写 const fan = room.group(...) 然后直接
     * 往 fan 上挂零件，如果组没被 add，零件的父节点就找不到，全散到原点。
     */
    group: (opts?: unknown, extra?: unknown) => {
      const desc = factory('group')(mergeOpts(opts, extra));
      add(desc);
      return desc;
    },
    keyframes: (target: SceneObjectDesc | string, frames: SceneAnimDesc['frames']) => animate(target, { type: 'keyframes', frames }),
    mood: setMood,
    set: setNode,
    reset: resetNode,
    list: listNodes,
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

  return { objects: [...objects], animations: [...animations], nodes: [...nodes], mood, ops };
}
