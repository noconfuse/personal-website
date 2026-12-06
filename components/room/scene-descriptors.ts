/** P-9 生成的场景补丁描述符：主线程和 Worker 共用的类型与校验。 */

export type Vec3 = [number, number, number];

export type SceneObjectKind =
  | 'text3d' | 'box' | 'sphere' | 'torus' | 'light' | 'spot'
  | 'cylinder' | 'cone' | 'plane' | 'crystal' | 'poster' | 'particles'
  /** 空组：复合物件的骨架，本身不渲染，作为零件的父节点 */
  | 'group';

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
  /** 挂到某个可寻址节点上：position/rotation 相对该节点，跟着本体移动/转向。留空则相对房间。 */
  attach?: string;
  /** 落在哪个载体上（desk.top / floor / chest.inside…）；求解器用它避让同面的其它物件 */
  parent?: string;
  /** 复合物件：父物件 id，位置与旋转相对父级 */
  group?: string;
  /** 求解器实际采用的方位词，回传给模型对齐说辞 */
  placedAt?: string;
  /** 期望位置被占用、已自动挪开 */
  moved?: boolean;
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
 * 原有灯具的可选属性。统一节点表用它们校验 beam/shape/material；
 * 强度是倍率，仍乘在电量档位上——断电时灯照旧灭，改灯不能绕过供电。
 */
export const LAMP_BEAMS = ['point', 'spot', 'glow'] as const;
export type LampBeam = typeof LAMP_BEAMS[number];
export const LAMP_SHAPES = ['cone', 'globe', 'ring', 'bare'] as const;
export type LampShape = typeof LAMP_SHAPES[number];
export const LAMP_MATERIALS = ['filament', 'frosted', 'neon'] as const;
export type LampMaterial = typeof LAMP_MATERIALS[number];

/* ------------------------------------------------------------------ *
 * 统一寻址：场景里每样能改的东西都是一张表里的一员，P-9 只需 room.set。
 * ------------------------------------------------------------------ */

/** 统一节点可改的属性；每类节点只允许其中一个子集，见 SCENE_NODES.props */
export type SceneProp =
  | 'color' | 'opacity' | 'open' | 'scale' | 'visible'
  | 'intensity' | 'beam' | 'shape' | 'material';

export type SceneNodeKind = 'structure' | 'lamp' | 'robot' | 'furniture' | 'part';

export type SceneNodeDef = {
  /** 唯一稳定 id；结构沿用旧名，灯加 lamp- 前缀避开与 ceiling/window 重名 */
  id: string;
  kind: SceneNodeKind;
  props: readonly SceneProp[];
  zh: string;
  en: string;
};

/**
 * 场景可寻址节点总表：墙窗门、原有灯、机器人部件、家具都在这里。
 * 这张表同时喂给执行引擎（校验）、渲染层（找目标）和 P-9 提示词（列清单），
 * 不再每加一类东西就单开一个 room.xxx API。
 */
export const SCENE_NODES: readonly SceneNodeDef[] = [
  // 固定结构：只能改表面，不能移动/删除
  { id: 'wall-back', kind: 'structure', props: ['color'], zh: '你正对着的墙（有窗和书桌）', en: 'the wall you face (window and desk)' },
  { id: 'wall-left', kind: 'structure', props: ['color'], zh: '你左手边的墙', en: 'the wall on your left' },
  { id: 'wall-right', kind: 'structure', props: ['color'], zh: '你右手边的墙', en: 'the wall on your right' },
  { id: 'wall-front', kind: 'structure', props: ['color'], zh: '你身后的墙', en: 'the wall behind you' },
  { id: 'ceiling', kind: 'structure', props: ['color'], zh: '天花板', en: 'ceiling' },
  { id: 'floor', kind: 'structure', props: ['color'], zh: '地板', en: 'floor' },
  { id: 'door', kind: 'structure', props: ['color'], zh: '封死的门', en: 'the sealed door' },
  { id: 'window', kind: 'structure', props: ['color', 'opacity', 'open'], zh: '窗（含玻璃与窗框）', en: 'the window (glass and frame)' },
  // 原有灯具：亮度仍受电量档位与断电约束
  { id: 'lamp-ceiling', kind: 'lamp', props: ['color', 'intensity', 'beam', 'shape', 'material'], zh: '头顶主灯', en: 'main ceiling lamp' },
  { id: 'lamp-monitor', kind: 'lamp', props: ['color', 'intensity'], zh: '显示器冷光', en: 'monitor glow' },
  { id: 'lamp-window', kind: 'lamp', props: ['color', 'intensity'], zh: '窗缝的海光', en: 'light through the window' },
  { id: 'lamp-sky', kind: 'lamp', props: ['color', 'intensity'], zh: '天窗的光', en: 'skylight' },
  // 机器人部件：核心色走供电机制，断电照样暗
  { id: 'robot-core', kind: 'robot', props: ['color'], zh: '胸口核心', en: 'chest core' },
  { id: 'robot-visor', kind: 'robot', props: ['color'], zh: '面罩', en: 'visor' },
  { id: 'robot-body', kind: 'robot', props: ['color', 'scale', 'visible'], zh: '机身', en: 'body' },
  { id: 'robot-head', kind: 'robot', props: ['color', 'scale', 'visible'], zh: '头', en: 'head' },
  { id: 'robot-antenna', kind: 'robot', props: ['color', 'scale', 'visible'], zh: '天线', en: 'antenna' },
  // 家具：颜色 / 缩放 / 显隐
  { id: 'desk', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '书桌', en: 'desk' },
  { id: 'bed', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '床', en: 'bed' },
  { id: 'computer', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '旧电脑', en: 'old computer' },
  { id: 'box', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '铁皮箱', en: 'tin box' },
  { id: 'tv', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '电视', en: 'TV' },
  { id: 'radio', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '收音机', en: 'radio' },
  { id: 'shelf', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '架子', en: 'shelf' },
  { id: 'stove', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '炉子', en: 'stove' },
  { id: 'ladder', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '梯子', en: 'ladder' },
  { id: 'toilet', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '马桶', en: 'toilet' },
  { id: 'farm', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '种植箱', en: 'planter' },
  { id: 'breaker', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '配电箱', en: 'breaker box' },
  { id: 'notice', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '告示板', en: 'notice board' },
  { id: 'poster', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '墙上的画', en: 'wall poster' },
  { id: 'calendar', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '日历', en: 'calendar' },
  { id: 'newspaper', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '报纸', en: 'newspaper' },
  { id: 'diary', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '日记本', en: 'diary' },
  { id: 'floodMark', kind: 'furniture', props: ['color', 'scale', 'visible'], zh: '水位刻痕', en: 'flood mark' },
];
export const SCENE_NODE_IDS: readonly string[] = SCENE_NODES.map((node) => node.id);
const NODE_BY_ID = new Map(SCENE_NODES.map((node) => [node.id, node]));
export function sceneNode(id: string): SceneNodeDef | undefined {
  return NODE_BY_ID.get(id);
}

/**
 * 家具的部件：`房间节点.部位` 两层点号 id。
 * room.set('desk',{color}) 换的是整张桌子，room.set('desk.top',{color}) 只换桌面。
 *
 * 这里只登记人能直接叫出名字的部位（桌腿、床垫、箱盖…），不做到每个 mesh
 * 一萝卜一坑——那会变成一张没人维护得动的长表。id 和 scene-manifest 的载体
 * id 同源：desk.top 既是「能把杯子放上去的面」，也是「能单独改色的桌面」。
 */
export type ScenePartDef = {
  id: string;
  /** 所属家具节点，复位时按它归属 */
  body: string;
  props: readonly SceneProp[];
  zh: string;
  en: string;
};

/** 部件统一允许改色与隐藏；缩放和位移留给整件家具，免得零件飞出去 */
const PART_PROPS: readonly SceneProp[] = ['color', 'visible'];

export const SCENE_PARTS: readonly ScenePartDef[] = [
  { id: 'desk.top', body: 'desk', props: PART_PROPS, zh: '桌面', en: 'desktop' },
  { id: 'desk.legs', body: 'desk', props: PART_PROPS, zh: '桌腿', en: 'desk legs' },
  { id: 'desk.rail', body: 'desk', props: PART_PROPS, zh: '桌下横档', en: 'desk rail' },
  { id: 'desk.books', body: 'desk', props: PART_PROPS, zh: '桌上的书堆', en: 'book stack' },
  { id: 'desk.paper', body: 'desk', props: PART_PROPS, zh: '桌上的纸', en: 'paper stack' },
  { id: 'desk.cup', body: 'desk', props: PART_PROPS, zh: '搪瓷杯', en: 'enamel cup' },
  { id: 'desk.sprout', body: 'desk', props: PART_PROPS, zh: '桌角的苗', en: 'seedling' },
  { id: 'desk.photo', body: 'desk', props: PART_PROPS, zh: '桌上的相框', en: 'photo frame' },
  { id: 'bed.frame', body: 'bed', props: PART_PROPS, zh: '床架和床头板', en: 'bed frame' },
  { id: 'bed.mattress', body: 'bed', props: PART_PROPS, zh: '床垫', en: 'mattress' },
  { id: 'bed.pillow', body: 'bed', props: PART_PROPS, zh: '枕头', en: 'pillow' },
  { id: 'bed.blanket', body: 'bed', props: PART_PROPS, zh: '羊毛毯', en: 'blanket' },
  { id: 'computer.body', body: 'computer', props: PART_PROPS, zh: '显示器和机箱外壳', en: 'computer shell' },
  { id: 'computer.screen', body: 'computer', props: PART_PROPS, zh: '屏幕画面', en: 'screen' },
  { id: 'computer.keyboard', body: 'computer', props: PART_PROPS, zh: '键盘和鼠标', en: 'keyboard and mouse' },
  { id: 'computer.fan', body: 'computer', props: PART_PROPS, zh: '散热风扇', en: 'fan' },
  { id: 'box.body', body: 'box', props: PART_PROPS, zh: '铁皮箱体', en: 'tin box body' },
  { id: 'box.lid', body: 'box', props: PART_PROPS, zh: '箱盖', en: 'box lid' },
  { id: 'box.lock', body: 'box', props: PART_PROPS, zh: '锁扣和标签', en: 'lock and tag' },
  { id: 'tv.crate', body: 'tv', props: PART_PROPS, zh: '木箱底座', en: 'crate' },
  { id: 'tv.body', body: 'tv', props: PART_PROPS, zh: '电视外壳', en: 'TV shell' },
  { id: 'tv.screen', body: 'tv', props: PART_PROPS, zh: '电视屏幕', en: 'TV screen' },
  { id: 'tv.antenna', body: 'tv', props: PART_PROPS, zh: '天线', en: 'antenna' },
  { id: 'radio.table', body: 'radio', props: PART_PROPS, zh: '小桌和下层隔板', en: 'side table' },
  { id: 'radio.body', body: 'radio', props: PART_PROPS, zh: '收音机外壳', en: 'radio shell' },
  { id: 'radio.face', body: 'radio', props: PART_PROPS, zh: '收音机面板', en: 'radio panel' },
  { id: 'shelf.posts', body: 'shelf', props: PART_PROPS, zh: '架子立柱', en: 'shelf posts' },
  { id: 'shelf.boards', body: 'shelf', props: PART_PROPS, zh: '三层隔板', en: 'shelf boards' },
  { id: 'shelf.stuff', body: 'shelf', props: PART_PROPS, zh: '架上的杂物', en: 'shelf clutter' },
  { id: 'stove.body', body: 'stove', props: PART_PROPS, zh: '炉身和炉门', en: 'stove body' },
  { id: 'stove.top', body: 'stove', props: PART_PROPS, zh: '炉台', en: 'stove top' },
  { id: 'stove.fire', body: 'stove', props: PART_PROPS, zh: '炉膛里的火', en: 'fire' },
  { id: 'stove.pipe', body: 'stove', props: PART_PROPS, zh: '烟囱', en: 'stove pipe' },
  { id: 'ladder.rails', body: 'ladder', props: PART_PROPS, zh: '梯子立杆', en: 'ladder rails' },
  { id: 'ladder.rungs', body: 'ladder', props: PART_PROPS, zh: '横档', en: 'ladder rungs' },
];

const PART_BY_ID = new Map(SCENE_PARTS.map((part) => [part.id, part]));
export function scenePart(id: string): ScenePartDef | undefined {
  return PART_BY_ID.get(id);
}
/** 带点号的一律按部件处理：先分父子再应用，父节点改色不会盖掉子部件 */
export function isScenePartId(id: string): boolean {
  return PART_BY_ID.has(id);
}

/** 给提示词用的紧凑清单：模型看不到渲染，不给清单它不知道能拆到哪一层 */
export function partIndexText(zh: boolean): string {
  const list = SCENE_PARTS.map((part) => `${part.id}(${zh ? part.zh : part.en})`).join(' / ');
  return zh
    ? `改整件家具用家具 id，只改其中一块用部件 id：${list}。部件只能改 color 和 visible。`
    : `Use the furniture id to change the whole piece, or a part id for one piece of it: ${list}. Parts accept color and visible only.`;
}

/** 对某个节点的一次编辑；合法属性由 SCENE_NODES 的 props 决定 */
export type SceneNodeEdit = {
  id: string;
  color?: string;
  opacity?: number;
  open?: number;
  scale?: number;
  visible?: boolean;
  intensity?: number;
  beam?: LampBeam;
  shape?: LampShape;
  material?: LampMaterial;
};

export type SceneRunResult = {
  source: string;
  note: string;
  objects: SceneObjectDesc[];
  animations: SceneAnimDesc[];
  /** 统一的节点编辑表；旧存档没有这个字段，读取时从 edits/lamps 迁移 */
  nodes: SceneNodeEdit[];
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
  'cylinder', 'cone', 'plane', 'crystal', 'poster', 'particles', 'group',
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

/** 颜色统一成 #rrggbb；模型常写 #c33 这种三位缩写，这里展开 */
export function normalizeHexColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (HEX_COLOR.test(v)) return v.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(v)) {
    return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`.toLowerCase();
  }
  return null;
}

function hex(value: unknown, fallback: string): string {
  return normalizeHexColor(value) ?? fallback;
}

function defaultDraw(kind: SceneObjectKind): number {
  if (kind === 'group') return 0;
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
  const data = input as { objects?: unknown; animations?: unknown; nodes?: unknown; ops?: unknown; mood?: unknown };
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
    if (kind === 'group') {
      // 组只是个骨架，尺寸用于占位与放置求解
      desc.width = num(item.width ?? item.size, 0.3, 0.02, 3);
      desc.height = num(item.height ?? item.size, 0.3, 0.02, 3);
      desc.depth = num(item.depth ?? item.size, 0.3, 0.02, 3);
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
    // 挂到节点上：只认总表里的 id，写错就当普通房间物件，避免挂到不存在的对象上失控
    if (typeof item.attach === 'string' && sceneNode(item.attach)) desc.attach = item.attach;
    // 放置元数据要透传：group 是零件局部坐标（落点回传必须排除，否则会把 [0,0.6,0] 当世界坐标说成「画面正中」）；
    // parent / placedAt / moved 是求解器给的事实，回传给模型才能按实际落点说话。
    if (typeof item.group === 'string' && seen.has(item.group)) desc.group = item.group;
    if (typeof item.parent === 'string') desc.parent = item.parent;
    if (typeof item.placedAt === 'string') desc.placedAt = item.placedAt;
    if (item.moved === true) desc.moved = true;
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

  const nodes: SceneNodeEdit[] = [];
  const nodeSeen = new Set<string>();
  if (Array.isArray(data.nodes)) {
    for (const raw of data.nodes) {
      const edit = normalizeNodeEdit(raw);
      if (!edit || nodeSeen.has(edit.id)) continue;
      nodes.push(edit);
      nodeSeen.add(edit.id);
    }
  }

  const draw = Math.min(MAX_SCENE_DRAW, objects.reduce((sum, item) => sum + (item.draw ?? 0), 0));
  return { source, note, objects, animations, nodes, draw, mood, createdAt: new Date().toISOString() };
}

/**
 * 校验单条节点编辑；Worker 输出与服务端的不可信输入都走这里。
 * 不在总表里的 id、不属于该类节点的属性一律忽略，防止越权改到房间结构之外。
 */
export function normalizeNodeEdit(raw: unknown): SceneNodeEdit | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === 'string' ? item.id : '';
  // 节点与部件共用同一份校验：desk 是整件家具，desk.top 只是桌面
  const def: { props: readonly SceneProp[] } | undefined = sceneNode(id) ?? scenePart(id);
  if (!def) return null;
  const allow = (prop: SceneProp) => (def.props as readonly string[]).includes(prop);
  const edit: SceneNodeEdit = { id };
  if (allow('color')) {
    const color = normalizeHexColor(item.color);
    if (color) edit.color = color;
  }
  if (allow('opacity') && item.opacity !== undefined) edit.opacity = num(item.opacity, 1, 0.1, 1);
  if (allow('open') && item.open !== undefined) edit.open = num(item.open, 0, 0, 1);
  if (allow('scale') && item.scale !== undefined) edit.scale = num(item.scale, 1, 0.3, 3);
  if (allow('visible') && typeof item.visible === 'boolean') edit.visible = item.visible;
  if (allow('intensity') && item.intensity !== undefined) edit.intensity = num(item.intensity, 1, 0, 2);
  if (allow('beam')) { const beam = enumOpt(item.beam, LAMP_BEAMS); if (beam) edit.beam = beam; }
  if (allow('shape')) { const shape = enumOpt(item.shape, LAMP_SHAPES); if (shape) edit.shape = shape; }
  if (allow('material')) { const material = enumOpt(item.material, LAMP_MATERIALS); if (material) edit.material = material; }
  const keys = Object.keys(edit);
  return keys.length > 1 ? edit : null;
}

/** 生成代码进入 Worker 前的静态检查；拦不住所有越狱，但足以挡住低级错误。 */
export function assertSceneCode(code: string): void {
  if (typeof code !== 'string' || !code.trim()) throw new Error('没有代码可以执行。');
  if (code.length > MAX_SCENE_CODE_CHARS) throw new Error(`代码太长，最多 ${MAX_SCENE_CODE_CHARS} 字符。`);
  const banned = /\b(eval|Function|constructor|importScripts|fetch|XMLHttpRequest|WebSocket|localStorage|indexedDB|process|require|globalThis|self|window|document)\b/;
  // 只看代码本身，先摘掉字符串和注释。
  // 不摘的话 room.set('lamp-window',…) 里的 window 会被当成浏览器 API，
  // 整段改造代码被拒——「装饰房间」十次有三次死在这儿，而模型根本不知道为什么。
  const hit = banned.exec(stripLiterals(code));
  if (hit) throw new Error(`代码里用了沙箱禁止的 API（${hit[0]}）。`);
}

/** 字符串字面量先于注释摘：这样 'http://x' 和 // don't 都不会互相带偏 */
function stripLiterals(code: string): string {
  return code
    // 模板串只摘字面部分，${…} 里的表达式留着——删干净就等于开了后门
    .replace(/`(?:\\[\s\S]|[^\\`])*`/g, (raw) => (raw.match(/\$\{[\s\S]*?\}/g) ?? []).join(' '))
    .replace(/'(?:\\.|[^\\'])*'/g, "''")
    .replace(/"(?:\\.|[^\\"])*"/g, '""')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ');
}
