/**
 * 房间的空间真值源：观察者基准 + 可放置部件（Part）。
 *
 * 三件事共用这一份数据，不再各写一套：
 *   1. 模型判断「往哪放」——每个 part 有自己的面、法向、可用尺寸；
 *   2. 求解器算落点——载体系（面平面 + u/v 轴）到世界坐标；
 *   3. room.set 判断「能改什么」——part 上的 props 白名单。
 *
 * 坐标约定：所有 box 都是**世界坐标的轴对齐盒** `[cx, cy, cz, w, h, d]`。
 * 房间里旋转过的家具（床 180°、架子 90°）转完仍是轴对齐的，只是宽深互换，
 * 所以这里不需要矩阵或四元数——轴对齐平面就够精确。
 *
 * 数字来自 build.ts 的真实几何（旋转过的家具已折算成世界轴对齐盒），
 * 改家具时这里要跟着改，否则放置会算到错的高度。
 */
import type { Locale } from '@/config/site';

export type Triple = [number, number, number];
/** 面的外法向 */
export type Axis = '+x' | '-x' | '+y' | '-y' | '+z' | '-z';

/* ------------------------------------------------------------------ *
 * 观察者基准：让「画面里」「右手边」「视线高度」都可计算
 * ------------------------------------------------------------------ */

export const VIEW = {
  eye: [0, 1.5, 1.9] as Triple,
  /** 视线方向 */
  forward: [0, 0, -1] as Triple,
  up: [0, 1, 0] as Triple,
  right: [1, 0, 0] as Triple,
  /** 竖直视角（度）；窄屏时 RoomExperience 会临时加大，这里取桌面基准值 */
  fov: 48,
  aspect: 1.6,
} as const;

export const ROOM_BOUNDS = { x: [-3.2, 3.2], y: [0, 2.55], z: [-2.6, 2.6] } as const;

/** 视锥半角的正切：竖直看 fov，水平按 aspect 展开。方位换算全用它 */
export const TAN_HALF_V = Math.tan((VIEW.fov * Math.PI) / 360);
export const TAN_HALF_H = TAN_HALF_V * VIEW.aspect;

/** 在给定距离上，画面可见范围（米）。模型说「画面右上角」时用它换算。 */
export function visibleExtent(distance: number): { height: number; width: number } {
  const height = 2 * distance * TAN_HALF_V;
  return { height, width: height * VIEW.aspect };
}

/**
 * 世界点 → 画面归一化坐标：x/y 都在 -1~1（左/下为负），depth 是沿视线的前向距离。
 * 「这个位置玩家看不看得见」只有一个标准答案，就是它。
 */
export type ScreenSpot = { x: number; y: number; depth: number; visible: boolean };

export function screenOf(point: Triple): ScreenSpot {
  const depth = VIEW.eye[2] - point[2];
  if (depth <= 0.06) return { x: 0, y: -9, depth, visible: false };
  const x = (point[0] - VIEW.eye[0]) / (depth * TAN_HALF_H);
  const y = (point[1] - VIEW.eye[1]) / (depth * TAN_HALF_V);
  return { x, y, depth, visible: Math.abs(x) <= 1 && Math.abs(y) <= 1 };
}

/** 画面列 + 进深 → 地面上的世界坐标；sx 用 -0.85~0.85，别贴边（会切掉一半） */
export function pointAtScreen(sx: number, depth: number): { x: number; z: number } {
  return { x: VIEW.eye[0] + sx * depth * TAN_HALF_H, z: VIEW.eye[2] - depth };
}

/**
 * 让物件「最低点」落进画面所需的最小进深。
 * 视角是水平的（没有俯角），所以地面本身要 3.37 米才进画面下缘；
 * 站在地上的东西，不管多高，脚都在 y=0——只能放到 3.4 米以外才看得见全貌。
 * 之前 dir 默认 1.2 米，算出来的落点全在画面下方，这就是「房间里根本没有」。
 */
export function minDepthToSee(lowestY = 0): number {
  return Math.max(0.55, (VIEW.eye[1] - lowestY) / TAN_HALF_V + 0.12);
}

/** 玩家背后到后墙的净距；视角固定朝前，这段距离里放什么都看不见 */
export function depthBehind(): number {
  return ROOM_BOUNDS.z[1] - VIEW.eye[2] - 0.05;
}

/* ------------------------------------------------------------------ *
 * 部件表
 * ------------------------------------------------------------------ */

export type PartKind =
  /** 朝上的支撑面：桌面、床垫、隔板、箱盖、头顶 */
  | 'support'
  /** 内部空间：桌子底下、箱子里面、床下 */
  | 'container'
  /** 竖直可挂面：屏幕、墙面 */
  | 'mount'
  /** 只参与碰撞，不放东西（机身、显示器的实体部分） */
  | 'solid';

export type PartDef = {
  id: string;
  /** 所属家具；room.set 改「整件家具」时按 body 归并 */
  body: string;
  zh: string;
  en: string;
  /** 世界轴对齐盒：[中心x, 中心y, 中心z, 宽, 高, 深] */
  box: [number, number, number, number, number, number];
  kind: PartKind;
  /** 可放置面的外法向；container / solid 没有 */
  face?: Axis;
  /** 该部件可改的属性；缺省继承 body 的通用集 */
  props?: readonly string[];
  /** 面四周收边，避免物件贴到边缘悬空。默认 0.02 */
  inset?: number;
};

const GENERAL_PROPS = ['color', 'material', 'emissive', 'opacity', 'visible'] as const;

export const PARTS: readonly PartDef[] = [
  /* ---- 地面与墙：最大的载体，也是「左前方」这类方位的落点 ---- */
  { id: 'floor', body: 'floor', zh: '地面', en: 'floor', box: [0, -0.01, 0, 6.4, 0.02, 5.2], kind: 'support', face: '+y', props: ['color'] },
  { id: 'ceiling', body: 'ceiling', zh: '天花板', en: 'ceiling', box: [0, 2.55, 0, 6.4, 0.02, 5.2], kind: 'support', face: '-y', props: ['color'] },
  { id: 'wall-back', body: 'wall-back', zh: '面前那面墙', en: 'wall you face', box: [0, 1.27, -2.6, 6.4, 2.55, 0.02], kind: 'mount', face: '+z', props: ['color'] },
  { id: 'wall-front', body: 'wall-front', zh: '身后那面墙', en: 'wall behind you', box: [0, 1.27, 2.6, 6.4, 2.55, 0.02], kind: 'mount', face: '-z', props: ['color'] },
  { id: 'wall-left', body: 'wall-left', zh: '左手边那面墙', en: 'wall on your left', box: [-3.2, 1.27, 0, 0.02, 2.55, 5.2], kind: 'mount', face: '+x', props: ['color'] },
  { id: 'wall-right', body: 'wall-right', zh: '右手边那面墙', en: 'wall on your right', box: [3.2, 1.27, 0, 0.02, 2.55, 5.2], kind: 'mount', face: '-x', props: ['color'] },

  /* ---- 书桌：桌面能放、桌下能塞 ---- */
  { id: 'desk.top', body: 'desk', zh: '桌面', en: 'desktop', box: [0, 0.74, -2.2, 1.75, 0.06, 0.72], kind: 'support', face: '+y', props: GENERAL_PROPS },
  { id: 'desk.under', body: 'desk', zh: '桌子底下', en: 'under the desk', box: [0, 0.36, -2.2, 1.6, 0.72, 0.6], kind: 'container', props: ['color'] },
  // 桌面上原有的零碎：不放东西，但新物件必须绕开它们
  { id: 'desk.books', body: 'desk', zh: '桌上的书堆', en: 'book stack', box: [0.72, 0.88, -2.39, 0.07, 0.22, 0.2], kind: 'solid' },
  { id: 'desk.paper', body: 'desk', zh: '桌上的纸堆', en: 'paper stack', box: [-0.62, 0.8, -2.3, 0.22, 0.06, 0.3], kind: 'solid' },
  { id: 'desk.photo', body: 'desk', zh: '桌上的相框', en: 'photo frame', box: [-0.48, 0.9, -2.05, 0.2, 0.26, 0.14], kind: 'solid' },
  { id: 'desk.cup', body: 'desk', zh: '桌上的搪瓷杯', en: 'enamel cup', box: [-0.2, 0.83, -2.02, 0.1, 0.12, 0.1], kind: 'solid' },
  { id: 'desk.sprout', body: 'desk', zh: '桌上的苗', en: 'seedling pot', box: [0.42, 0.82, -2.04, 0.11, 0.12, 0.11], kind: 'solid' },
  { id: 'desk.keyboard', body: 'desk', zh: '键盘', en: 'keyboard', box: [0, 0.79, -1.86, 0.44, 0.03, 0.15], kind: 'solid' },

  /* ---- 电脑：屏幕可挂、机顶可放，机身只挡路 ---- */
  { id: 'computer.screen', body: 'computer', zh: '显示器屏幕', en: 'monitor screen', box: [0, 1.07, -2.055, 0.46, 0.35, 0.02], kind: 'mount', face: '+z', props: ['color', 'material', 'emissive'] },
  { id: 'computer.top', body: 'computer', zh: '电脑顶上', en: 'top of the computer', box: [0, 1.05, -2.28, 0.58, 0.46, 0.44], kind: 'support', face: '+y', props: ['color', 'material', 'emissive'] },
  { id: 'computer.case', body: 'computer', zh: '电脑机身', en: 'computer body', box: [0, 1.05, -2.28, 0.58, 0.46, 0.44], kind: 'solid', props: ['color'] },

  /* ---- 铁皮箱：箱盖能放，箱内能塞 ---- */
  { id: 'chest.lid', body: 'box', zh: '铁皮箱盖', en: 'tin box lid', box: [0.34, 0.222, -2.32, 0.46, 0.045, 0.32], kind: 'support', face: '+y', props: ['color'] },
  { id: 'chest.inside', body: 'box', zh: '铁皮箱里面', en: 'inside the tin box', box: [0.34, 0.1, -2.32, 0.4, 0.18, 0.26], kind: 'container', props: ['color'] },
  { id: 'chest.body', body: 'box', zh: '铁皮箱箱体', en: 'tin box body', box: [0.34, 0.1, -2.32, 0.44, 0.2, 0.3], kind: 'solid', props: ['color'] },

  /* ---- 床：床垫能放，床下能塞 ---- */
  { id: 'bed.mattress', body: 'bed', zh: '床垫', en: 'mattress', box: [-2.05, 0.42, 1.7, 0.78, 0.18, 1.42], kind: 'support', face: '+y', props: ['color'] },
  { id: 'bed.under', body: 'bed', zh: '床底下', en: 'under the bed', box: [-2.05, 0.15, 1.7, 0.86, 0.26, 1.5], kind: 'container', props: ['color'] },
  { id: 'bed.headboard', body: 'bed', zh: '床头板', en: 'headboard', box: [-2.05, 0.5, 2.48, 0.9, 0.56, 0.06], kind: 'mount', face: '-z', props: ['color'] },

  /* ---- 窗台：种苗那个铁罐就放在这儿，玩家也常往上摆东西 ---- */
  { id: 'sill.top', body: 'window', zh: '窗台', en: 'window sill', box: [-2.135, 1.5, -2.43, 0.87, 0.24, 0.22], kind: 'support', face: '+y', props: ['color'] },

  /* ---- 其余家具：有顶面的能放，没顶面的只挡路 ---- */
  { id: 'tv.top', body: 'tv', zh: '电视顶上', en: 'top of the TV', box: [2.72, 0.79, -1.55, 1.12, 1.58, 1.12], kind: 'support', face: '+y', props: ['color'] },
  { id: 'crate.top', body: 'crate', zh: '木箱顶', en: 'top of the crate', box: [2.42, 0.21, 1.5, 0.52, 0.42, 0.52], kind: 'support', face: '+y', props: ['color'] },
  { id: 'barrel.top', body: 'barrel', zh: '铁桶顶', en: 'top of the barrel', box: [-2.75, 0.385, 0.55, 0.58, 0.77, 0.58], kind: 'support', face: '+y', props: ['color'] },
  { id: 'toilet.top', body: 'toilet', zh: '马桶盖上', en: 'top of the toilet', box: [2.855, 0.435, 1.18, 0.73, 0.87, 0.5], kind: 'support', face: '+y', props: ['color'] },
  // 炉子那件整体算到 2.5 米（含烟囱），顶面不可放——不放支撑面，只当障碍
  { id: 'stove.body', body: 'stove', zh: '炉子', en: 'stove', box: [1.92, 1.25, 0.98, 0.62, 2.5, 0.62], kind: 'solid' },
  { id: 'radio.body', body: 'radio', zh: '收音机', en: 'radio', box: [-2.78, 0.385, -1.5, 0.74, 0.77, 0.72], kind: 'solid' },
  { id: 'ladder.body', body: 'ladder', zh: '梯子', en: 'ladder', box: [1.7, 1.25, -0.7, 0.24, 2.5, 0.5], kind: 'solid' },
  { id: 'door.body', body: 'door', zh: '封死的门', en: 'sealed door', box: [2.14, 1.04, -2.5, 1.32, 2.08, 0.17], kind: 'solid' },
  // 杂物堆：本体只当障碍，但顶面是整个画面左边最大的一块可放面。
  // 顶面高度取 0.56 而不是包围盒的 0.72——那堆东西高低不平，按包围盒放会明显悬空。
  { id: 'scrap.body', body: 'scrap', zh: '杂物堆', en: 'pile of scrap', box: [-1.72, 0.36, -1.4, 2.34, 0.72, 1.89], kind: 'solid' },
  { id: 'scrap.top', body: 'scrap', zh: '杂物堆顶上', en: 'top of the scrap pile', box: [-1.72, 0.28, -1.4, 2.34, 0.56, 1.89], kind: 'support', face: '+y', props: ['color'] },

  /* ---- 架子：三层隔板，各算各的 ---- */
  { id: 'shelf.level-1', body: 'shelf', zh: '架子最下层', en: 'shelf bottom', box: [-2.86, 0.335, 0.85, 0.42, 0.03, 0.68], kind: 'support', face: '+y', props: ['color'] },
  { id: 'shelf.level-2', body: 'shelf', zh: '架子中层', en: 'shelf middle', box: [-2.86, 0.775, 0.85, 0.42, 0.03, 0.68], kind: 'support', face: '+y', props: ['color'] },
  { id: 'shelf.level-3', body: 'shelf', zh: '架子最上层', en: 'shelf top', box: [-2.86, 1.215, 0.85, 0.42, 0.03, 0.68], kind: 'support', face: '+y', props: ['color'] },
  // 架上原有的东西（旋转 90° 后已换算成世界坐标）
  { id: 'shelf.jars', body: 'shelf', zh: '架上的一排罐子', en: 'row of jars', box: [-2.86, 0.4, 0.84, 0.13, 0.13, 0.5], kind: 'solid' },
  { id: 'shelf.tin', body: 'shelf', zh: '架上的罐头盒', en: 'canned box', box: [-2.8, 0.4, 0.69, 0.14, 0.12, 0.2], kind: 'solid' },
  { id: 'shelf.crank', body: 'shelf', zh: '架上的手摇收音机', en: 'crank radio', box: [-2.82, 0.83, 0.95, 0.1, 0.09, 0.18], kind: 'solid' },
  { id: 'shelf.cloth', body: 'shelf', zh: '架上的叠布', en: 'folded cloth', box: [-2.86, 1.26, 0.85, 0.26, 0.09, 0.3], kind: 'solid' },

  /* ---- P-9：头顶能放东西（它自己会晃，靠 attach 跟随） ---- */
  { id: 'robot.head', body: 'robot', zh: 'P-9 头顶', en: "P-9's head", box: [-1.95, 1.36, -1.84, 0.34, 0.26, 0.3], kind: 'support', face: '+y', props: ['color', 'scale', 'visible'] },
  { id: 'robot.torso', body: 'robot', zh: 'P-9 机身', en: "P-9's torso", box: [-1.95, 0.92, -1.85, 0.44, 0.62, 0.3], kind: 'solid', props: ['color', 'scale', 'visible'] },
  { id: 'robot.visor', body: 'robot', zh: 'P-9 面罩', en: "P-9's visor", box: [-1.95, 1.375, -1.842, 0.3, 0.13, 0.02], kind: 'mount', face: '+z', props: ['color'] },
];

const PART_BY_ID = new Map(PARTS.map((part) => [part.id, part]));

export function findPart(id: string): PartDef | undefined {
  return PART_BY_ID.get(id);
}

/** 能往上放东西的部件（有面、且不是纯碰撞体） */
export function carriers(): PartDef[] {
  return PARTS.filter((part) => Boolean(part.face) && part.kind !== 'solid');
}

/** 内腔：可以「塞进去」 */
export function containers(): PartDef[] {
  return PARTS.filter((part) => part.kind === 'container');
}

export function partsOfBody(body: string): PartDef[] {
  return PARTS.filter((part) => part.body === body);
}

/* ------------------------------------------------------------------ *
 * 载体系：面平面 + u/v 轴
 * ------------------------------------------------------------------ */

export type FaceFrame = {
  /** 面中心的世界坐标 */
  origin: Triple;
  normal: Triple;
  uAxis: Triple;
  vAxis: Triple;
  /** u / v 方向的半长（已扣掉收边） */
  halfU: number;
  halfV: number;
};

const AXIS_VEC: Record<Axis, Triple> = {
  '+x': [1, 0, 0], '-x': [-1, 0, 0],
  '+y': [0, 1, 0], '-y': [0, -1, 0],
  '+z': [0, 0, 1], '-z': [0, 0, -1],
};

/** 面平面上的两个切向轴：水平面用 x/z，竖直面用另一个水平轴 + y */
function tangents(face: Axis): [Triple, Triple] {
  if (face === '+y' || face === '-y') return [[1, 0, 0], [0, 0, 1]];
  if (face === '+z' || face === '-z') return [[1, 0, 0], [0, 1, 0]];
  return [[0, 0, 1], [0, 1, 0]];
}

/**
 * 把部件的一个面展开成可计算的载体系。
 * 传 null 时按「朝上的面」处理（container 用它算底面）。
 */
export function faceFrame(part: PartDef): FaceFrame | null {
  const face = part.face ?? (part.kind === 'container' ? '+y' : undefined);
  if (!face) return null;
  const [cx, cy, cz, w, h, d] = part.box;
  const inset = part.inset ?? 0.02;
  const normal = AXIS_VEC[face];
  const [uAxis, vAxis] = tangents(face);
  const origin: Triple = [
    cx + (normal[0] * w) / 2,
    cy + (normal[1] * h) / 2,
    cz + (normal[2] * d) / 2,
  ];
  const horizontal = face === '+y' || face === '-y';
  const halfU = Math.max(0.02, (horizontal ? w : face === '+z' || face === '-z' ? w : d) / 2 - inset);
  const halfV = Math.max(0.02, (horizontal ? d : h) / 2 - inset);
  return { origin, normal, uAxis, vAxis, halfU, halfV };
}

/* ------------------------------------------------------------------ *
 * 方位：玩家口语 → 世界向量
 * ------------------------------------------------------------------ */

/**
 * 八个水平方位。
 *
 * 关键：**方位一律按画面算，不按世界坐标轴**。
 * 玩家说「左手边」，指的是画面左边那片，不是世界 -X（那是玩家正侧面的身后，
 * 相机转 90° 才看得见）。以前用世界单位向量，`dir:'left'` 落在玩家正侧面，
 * 进深 0，等于扔到画面外——玩家说的「房间里根本没有」就是它。
 *
 * sx = 落在画面的哪一列（-1 最左、0 正中、+1 最右）；behind = 在玩家背后。
 * sx 取 ±0.85 不取 ±1：贴边会把物件切掉一半。
 *
 * behind 的几条**只是留作识别**：视角固定朝前、玩家不会转身，坐到那里就永远看不见，
 * 求解器一见到 behind 就报错，让模型改用 front / left / right。
 */
export type DirSpec = { sx: number; behind?: boolean };

export const DIRECTIONS: Record<string, DirSpec> = {
  front: { sx: 0 },
  // 「左前方」是画面中偏左一点，不是贴着杂物堆的极左。
  // 原来 ±0.45 正好落进杂物堆，0.6 米的树必报错，模型只能改口说「放不下」。
  'front-left': { sx: -0.28 },
  left: { sx: -0.85 },
  'front-right': { sx: 0.28 },
  right: { sx: 0.85 },
  back: { sx: 0, behind: true },
  'back-left': { sx: -0.5, behind: true },
  'back-right': { sx: 0.5, behind: true },
  // 组合词顺序不限，语义按画面列理解
  'left-front': { sx: -0.28 },
  'right-front': { sx: 0.28 },
  'left-back': { sx: -0.5, behind: true },
  'right-back': { sx: 0.5, behind: true },
};

export function normalizeDirection(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const key = input.trim().toLowerCase().replace(/[\s_]+/g, '-');
  return DIRECTIONS[key] ? key : null;
}

/* ------------------------------------------------------------------ *
 * 给提示词用的索引
 * ------------------------------------------------------------------ */

const n = (v: number) => String(Number(v.toFixed(2)));
const sizeText = (part: PartDef) => {
  const [, , , w, h, d] = part.box;
  return `${n(w)}×${n(d)}${part.face === '+y' || part.face === '-y' ? '' : `×${n(h)}`}`;
};

/** 可放置载体的紧凑索引：只给 id、名称、面尺寸，占用情况由 probe 现查 */
export function carrierIndexText(locale: Locale): string {
  const zh = locale === 'zh';
  const rows = carriers().map((part) => `${part.id}=${zh ? part.zh : part.en}(${sizeText(part)})`).join(' ');
  const bags = containers().map((part) => `${part.id}=${zh ? part.zh : part.en}`).join(' ');
  return zh
    ? `可放东西的载体（写法 {on:'载体id'}；括号是可用面尺寸）：${rows}。\n能塞进去的内部（写法 {in:'部件id'}）：${bags}。`
    : `Carriers for {on:'id'} (bracket = usable face size): ${rows}.\nInteriors for {in:'id'}: ${bags}.`;
}

/**
 * 家具在「画面里」的方位——模型看不到画面，这是它回答「床在哪」「电视在哪边」的唯一依据。
 *
 * 关键：方位按**画面列**（screenOf().x）算，不按世界坐标。
 * 床在世界 x=-2.05（左边），但它贴着玩家左后肩、进深只有 0.9 米，
 * 画面列是 -3.1——根本不在画面里。以前空间表只说「床垫能放 0.78 米」，
 * 模型就靠猜，把床说成「右手边」。这里把每件家具真实落在画面哪、看不看得见
 * 直接写出来，让它有事实可依。
 *
 * 可见性用家具包围盒的 8 个角判断：只要有一个角进画面就算看得见。
 */
type Bearing = { id: string; zh: string; en: string; side: 'left' | 'center' | 'right'; visible: boolean; sx: number; depth: number };

function furnitureBearings(): Bearing[] {
  const groups = new Map<string, PartDef[]>();
  for (const part of PARTS) {
    // 地面、墙、天花板、P-9 不是「家具」，玩家不会问它们在哪一侧
    if (['floor', 'ceiling', 'wall-back', 'wall-front', 'wall-left', 'wall-right', 'robot'].includes(part.body)) continue;
    const list = groups.get(part.body) ?? [];
    list.push(part);
    groups.set(part.body, list);
  }
  const out: Bearing[] = [];
  for (const [body, parts] of Array.from(groups.entries())) {
    let sxSum = 0;
    let depthSum = 0;
    let samples = 0;
    let visible = false;
    let zh = parts[0].zh;
    let en = parts[0].en;
    for (const part of parts) {
      const [cx, cy, cz, w, h, d] = part.box;
      for (const dx of [-1, 1]) for (const dy of [-1, 1]) for (const dz of [-1, 1]) {
        const s = screenOf([cx + (dx * w) / 2, cy + (dy * h) / 2, cz + (dz * d) / 2]);
        if (s.visible) visible = true;
        if (s.depth > 0.06) { sxSum += s.x; depthSum += s.depth; samples += 1; }
      }
      // 整件的名字优先用「床」而不是「床垫」：parts[0] 是床垫时也能叫对
      if (part.id === body || part.id === `${body}.body`) { zh = part.zh; en = part.en; }
    }
    if (!samples) continue;
    const sx = sxSum / samples;
    const side = sx < -0.3 ? 'left' : sx > 0.3 ? 'right' : 'center';
    out.push({ id: body, zh, en, side, visible, sx, depth: depthSum / samples });
  }
  return out.sort((a, b) => a.sx - b.sx);
}

/** 给空间地图用的一行家具方位表 */
export function furnitureBearingText(locale: Locale): string {
  const zh = locale === 'zh';
  const sideZh = { left: '画面左', center: '画面正中', right: '画面右' };
  const sideEn = { left: 'frame-left', center: 'frame-centre', right: 'frame-right' };
  const rows = furnitureBearings().map((b) => {
    const side = zh ? sideZh[b.side] : sideEn[b.side];
    const seen = b.visible
      ? (zh ? '玩家看得见' : 'visible')
      : (zh ? '**画面外·玩家看不见**' : '**off-screen·invisible**');
    const name = zh ? b.zh : b.en;
    return zh
      ? `${name}(${b.id})=${side}·${seen}，离眼约${b.depth.toFixed(1)}米`
      : `${name}(${b.id})=${side}, ${seen}, ~${b.depth.toFixed(1)}m from eye`;
  }).join('；');
  return zh
    ? `家具在哪（按画面算，不是世界坐标；**这是你说某件家具方位时唯一可信的依据，不许猜**）：${rows}。`
      + '看不见的家具（床、炉子、架子、铁桶、马桶、木箱）都在玩家身边或身后，玩家说「放到它前面」时它自己是不在画面里的——'
      + '照实说「那件家具在你看不见的地方」，再问要不要放到画面里靠近它那一侧。'
    : `Where the furniture is (measured in the frame, not world coords; **the only trustworthy source when you name a piece's position — never guess**): ${rows}.`
      + ' Furniture marked invisible (bed, stove, shelf, barrel, toilet, crate) sits beside or behind the visitor, out of the frame. '
      + 'If asked to put something "in front of" one, say plainly that piece is out of view and ask whether to place it on the near side of the frame instead.';
}

/** 观察者基准的紧凑说明 */
export function viewText(locale: Locale): string {
  const zh = locale === 'zh';
  const [ex, ey, ez] = VIEW.eye;
  const groundDepth = Number((ey / TAN_HALF_V).toFixed(1));
  const h = (v: number) => String(Number(v.toFixed(2)));
  const behind = h(depthBehind());
  return zh
    ? `视点固定在 (${ex},${ey},${ez})，视线水平朝 -Z，竖直视角 ${VIEW.fov}°、水平约 ${h((Math.atan(TAN_HALF_H) * 360) / Math.PI)}°：屏幕右=+X、屏幕上=+Y、屏幕里=-Z；进深 d 处画面左右边缘是 x=±${h(TAN_HALF_H)}d。`
      + `因为视线是平的，**地面本身要 ${groundDepth} 米开外才进画面下缘**：站在地上的东西（不管多高）只能放在 z<-1.5 那片；z>-1.5 的近处地面上摆什么都看不见，那里只有桌面那么高的家具进得了画面。`
      + `「左手边」= 画面左半边，不是世界的 -X 方向（世界 -X 在玩家正侧面，要转头 90° 才看得见）。`
      + `**玩家不能转身**：视角固定朝前，背后只有 ${behind} 米后墙，back / back-left / back-right 一个都不能用，用了求解器直接报错。想表达「屋子里更深的地方」就用 front 并把 distance 调大（3.4~4.2 已经贴前墙）。`
    : `Eye fixed at (${ex},${ey},${ez}), level gaze facing -Z, vertical fov ${VIEW.fov}°, horizontal about ${h((Math.atan(TAN_HALF_H) * 360) / Math.PI)}°: screen-right=+X, screen-up=+Y, into-screen=-Z; at depth d the frame's side edges are at x=±${h(TAN_HALF_H)}d.`
      + ` Because the gaze is level, **the floor itself only enters the bottom edge at ${groundDepth} m depth**: anything standing on the floor (whatever its height) can only sit beyond z=-1.5; place it closer and the visitor sees nothing — only desk-height furniture shows up in that near band.`
      + ` "On the left" means the left half of the frame, NOT world -X (that is directly beside the visitor, a 90° head turn away).`
      + ` **The visitor cannot turn around**: the gaze is locked forward and only ${behind} m of back wall sits behind them, so back / back-left / back-right are all rejected by the solver. To mean "deeper into the room", use front with a larger distance (3.4~4.2 already touches the far wall).`;
}
