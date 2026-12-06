/**
 * 落点求解器：把「往桌面上放个杯子」变成精确的世界坐标。
 *
 * 模型不再自己算坐标，只表达意图（on / in / above / dir）；
 * 这里负责载体系变换、footprint 求交、冲突时找最近空位。
 * 纯函数、无 THREE/DOM 依赖，浏览器 Worker 与服务端预检跑同一份。
 *
 * 为什么不是「点位表」：载体是连续的面，同一面能放任意多件，
 * 只要不重叠——每件的位置由当前占用实时算，不是预先钉死的坑。
 */
import {
  DIRECTIONS, PARTS, ROOM_BOUNDS, TAN_HALF_H, VIEW,
  findPart, faceFrame, minDepthToSee, normalizeDirection, pointAtScreen, screenOf,
  type FaceFrame, type PartDef, type Triple,
} from './scene-manifest';

const EPS = 1e-4;

/** 物件在落点处占的体积（米） */
export type Footprint = { w: number; d: number; h: number };

/** 已经放在房间里的东西，用来避让 */
export type PlacedObject = {
  id: string;
  /** 所属载体；undefined 表示自由摆放 */
  parent?: string;
  position: Triple;
  w: number;
  d: number;
  h: number;
};

export type SpotWord = 'left' | 'right' | 'center' | 'front' | 'back';

export type NearSide = 'front' | 'left' | 'right' | 'back';

export type PlacementIntent =
  | { on: string; at?: SpotWord; offset?: [number, number]; gap?: number }
  | { in: string; at?: SpotWord; offset?: [number, number]; gap?: number }
  | { above: string; height?: number; offset?: [number, number] }
  /** sxOverride 是 near 内部换算出的精确画面列，外部写 dir 时不用管 */
  | { dir: string; distance?: number; height?: 'floor' | 'eye' | 'ceiling'; sxOverride?: number }
  /** 相对某件家具：「床前面」「电视旁边」。按家具在画面里的那一侧求解，不靠模型猜方位词 */
  | { near: string; side?: NearSide; distance?: number; height?: 'floor' | 'eye' | 'ceiling' };

export type Placement = {
  position: Triple;
  /** 落在哪个载体上；自由方位时是 floor */
  parent?: string;
  /** 实际采用的方位词 */
  at: string;
  /** 期望位置被占用、自动挪开过 */
  moved: boolean;
  /** 载体面的可用尺寸 */
  face?: { w: number; d: number };
  /** 这个面上已有几件东西 */
  occupied: number;
  /** 落在能看见的画面里吗；false 表示要转头或根本在视野外 */
  onScreen: boolean;
  /** 画面里的位置（-1 左/下，+1 右/上），给模型描述落点用 */
  screen: { x: number; y: number };
  /** 为了进画面，进深被自动拉远过 */
  pushedBack: boolean;
};

export class PlacementError extends Error {}

type Rect = { u: number; v: number; w: number; d: number };

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.u < b.u + b.w - EPS && b.u < a.u + a.w - EPS
    && a.v < b.v + b.d - EPS && b.v < a.v + a.d - EPS
  );
}

/**
 * 静态障碍：把会挡路的三维盒投影到目标面上，坐标**相对面中心**。
 * 支撑面投影到 (x, z)；竖直的 z 面投影到 (x, y)，x 面投影到 (z, y)。
 * 只有在法向上与「物件实际占的高度区间」有重叠才算挡路——
 * 桌面自己不算障碍，但显示器（从桌面上方立起来）算。
 */
/** outer 的三维盒是否完全包住 inner（箱体包住内腔时，外壳不该挡住自己内部） */
function contains(outer: PartDef['box'], inner: PartDef['box']): boolean {
  const [ox, oy, oz, ow, oh, od] = outer;
  const [ix, iy, iz, iw, ih, id] = inner;
  return ox - ow / 2 <= ix - iw / 2 + EPS && ox + ow / 2 >= ix + iw / 2 - EPS
    && oy - oh / 2 <= iy - ih / 2 + EPS && oy + oh / 2 >= iy + ih / 2 - EPS
    && oz - od / 2 <= iz - id / 2 + EPS && oz + od / 2 >= iz + id / 2 - EPS;
}

function staticRects(part: PartDef, fp: Footprint, frame: FaceFrame, faceY: number): Rect[] {
  const horizontal = !part.face || part.face === '+y' || part.face === '-y';
  const [ox, oy, oz] = frame.origin;
  const rects: Rect[] = [];
  for (const other of PARTS) {
    // 只排除载体自身；同一件家具上的其它部件照样要挡路
    // （显示器从桌面上立起来，桌面放杯子时必须避开它）
    if (other.id === part.id) continue;
    if (other.kind === 'container') continue;
    // 外壳包着内腔：塞进箱子里时，箱体本身不算障碍
    if (contains(other.box, part.box)) continue;
    const [cx, cy, cz, w, h, d] = other.box;
    const y1 = cy - h / 2;
    const y2 = cy + h / 2;
    let u: number;
    let v: number;
    let uw: number;
    let vd: number;
    if (horizontal) {
      if (y2 <= faceY + EPS || y1 >= faceY + fp.h - EPS) continue;
      // 离这张面太远的家具不进障碍表
      if (Math.abs(cx - ox) > frame.halfU + w / 2 + 0.1) continue;
      if (Math.abs(cz - oz) > frame.halfV + d / 2 + 0.1) continue;
      u = cx - ox; v = cz - oz; uw = w; vd = d;
    } else if (part.face === '+z' || part.face === '-z') {
      // 挂在某个 z 平面上：只看贴着这层的东西
      if (Math.abs(cz - oz) > Math.max(d, fp.d) / 2 + 0.08) continue;
      u = cx - ox; v = cy - oy; uw = w; vd = h;
    } else {
      if (Math.abs(cx - ox) > Math.max(w, fp.w) / 2 + 0.08) continue;
      u = cz - oz; v = cy - oy; uw = d; vd = h;
    }
    rects.push({ u: u - uw / 2, v: v - vd / 2, w: uw, d: vd });
  }
  return rects;
}

/** 已经放在这个面上的东西（同样转成相对面中心的偏移） */
function placedRects(part: PartDef, frame: FaceFrame, placed: PlacedObject[]): Rect[] {
  const horizontal = !part.face || part.face === '+y' || part.face === '-y';
  const [ox, oy, oz] = frame.origin;
  return placed
    .filter((item) => item.parent === part.id)
    .map((item) => {
      const [x, y, z] = item.position;
      const u = horizontal ? x - ox : z - oz;
      const v = horizontal ? z - oz : y - oy;
      const uw = horizontal ? item.w : item.d;
      const vd = horizontal ? item.d : item.h;
      return { u: u - uw / 2, v: v - vd / 2, w: uw, d: vd };
    });
}

/** 方位词 → 面的局部偏移（u 水平、v 纵深/高度） */
function spotOffset(at: SpotWord | undefined, part: PartDef, fp: Footprint): [number, number] {
  const frame = faceFrame(part);
  if (!frame) return [0, 0];
  const uMax = Math.max(0, frame.halfU - fp.w / 2);
  const vMax = Math.max(0, frame.halfV - fp.d / 2);
  switch (at) {
    case 'left': return [-uMax * 0.7, 0];
    case 'right': return [uMax * 0.7, 0];
    case 'front': return [0, -vMax * 0.7];
    case 'back': return [0, vMax * 0.7];
    default: return [0, 0];
  }
}

/**
 * 地面上的方位词 → 画面坐标。
 * 地面是整间屋子，不能像桌面那样按「面内偏移」摆：玩家说「地上左边」
 * 指的是画面左半边那块空地，所以先定画面列和进深，再换算回 u/v。
 * back 保持真的在身后（进深 0.5），不参与「往远推」——玩家明说了后面。
 */
const FLOOR_SPOTS: Record<SpotWord, { sx: number; depth: number }> = {
  /** 贴画面下缘：地面可见带本身就是从 3.37 米开始的 */
  center: { sx: 0, depth: 2.8 },
  left: { sx: -0.78, depth: 2.8 },
  right: { sx: 0.78, depth: 2.8 },
  /** 靠屋子最里面，画面上更靠中上，和 center 拉开距离 */
  front: { sx: 0, depth: 4.2 },
  /** 保留只为类型完整；调用前已被「身后不可见」的守卫拦下 */
  back: { sx: 0, depth: 0.5 },
};

function floorSpot(at: SpotWord, fp: Footprint, frame: FaceFrame): [number, number] {
  const spot = FLOOR_SPOTS[at];
  const depth = Math.max(spot.depth, minDepthToSee(0));
  const point = pointAtScreen(spot.sx, depth);
  return [point.x - frame.origin[0], point.z - frame.origin[2]];
}

/**
 * 地面那一侧放不下时，告诉模型「换个载体放哪」——光说「放不下」它只能瞎猜。
 *
 * 关键在于：画面左边的地面其实只有 1 米宽的可见带，还被杂物堆占着；
 * 真正好用的大面是**杂物堆顶上**（2.34×1.89、y≈0.72，和桌面一样高、完全进画面）。
 * 以前只把它当实体障碍，等于把画面左边最大的一块面白扔了。
 */
function sideCarrierHint(sx: number, fp: Footprint): string {
  const fitsOn = (id: string) => {
    const part = findPart(id);
    return Boolean(part && fp.w <= part.box[3] - 0.04 && fp.d <= part.box[5] - 0.04);
  };
  if (sx < -0.15 && fitsOn('scrap.top')) {
    return '画面左边那块地是被杂物堆占着的，但**杂物堆顶上**是这一侧最大的一块面（{on:\'scrap.top\'}，2.34×1.89，高度约 0.56，和桌面差不多——完全看得见）。要放在这一侧就直接用它；换载体落点会变，描述方位时按实际落点说，不要照抄这句。';
  }
  if (sx > 0.15 && fitsOn('tv.top')) {
    return '画面右边可以放到「电视顶上」（{on:\'tv.top\'}），它就在右手边。';
  }
  if (fitsOn('desk.top')) {
    return '可以放到桌面上（{on:\'desk.top\'}），或者换成小一点的。';
  }
  return '这一侧确实没有能放下它的面，换成小一点的，或者改挂到墙上（poster / plane）。';
}

function fitsOn(
  u: number,
  v: number,
  fp: Footprint,
  frame: { halfU: number; halfV: number },
  obstacles: Rect[],
): boolean {
  if (Math.abs(u) + fp.w / 2 > frame.halfU + EPS) return false;
  if (Math.abs(v) + fp.d / 2 > frame.halfV + EPS) return false;
  const rect: Rect = { u: u - fp.w / 2, v: v - fp.d / 2, w: fp.w, d: fp.d };
  return !obstacles.some((o) => overlaps(rect, o));
}

/**
 * 从期望点开始环形外扩，找最近的合法落点。
 *
 * 搜索是**渐进**的：先在 1.6 米内按 4 厘米密搜（常规摆放让一点点就够），
 * 找不到再按 8 厘米粗搜整块面。只做细搜的话，左侧那种「期望点在杂物堆里、
 * 好位置在 2 米开外」的情况会误判成「整片放不下」——其实是没找够远。
 */
function nearestFree(
  u: number,
  v: number,
  fp: Footprint,
  frame: { halfU: number; halfV: number },
  obstacles: Rect[],
  /** 额外约束，比如「必须落在画面里」；外扩时只接受满足它的点 */
  accept?: (u: number, v: number) => boolean,
  /** 手工指定搜索范围（报错文案要粗搜整块面时用） */
  reach: { step?: number; radius?: number } = {},
): { u: number; v: number } | null {
  const ok = (cu: number, cv: number) => fitsOn(cu, cv, fp, frame, obstacles) && (!accept || accept(cu, cv));
  if (ok(u, v)) return { u, v };

  const sweep = (step: number, fromRadius: number, toRadius: number) => {
    const from = Math.max(1, Math.ceil(fromRadius / step));
    const to = Math.ceil(toRadius / step);
    for (let ring = from; ring <= to; ring += 1) {
      const r = ring * step;
      const samples = Math.max(12, Math.round((2 * Math.PI * r) / step));
      let best: { u: number; v: number } | null = null;
      let bestDist = Infinity;
      for (let i = 0; i < samples; i += 1) {
        const angle = (i / samples) * Math.PI * 2;
        const cu = u + Math.cos(angle) * r;
        const cv = v + Math.sin(angle) * r;
        if (!ok(cu, cv)) continue;
        const dist = Math.hypot(cu - u, cv - v);
        if (dist < bestDist) { bestDist = dist; best = { u: cu, v: cv }; }
      }
      if (best) return best;
    }
    return null;
  };

  if (reach.step || reach.radius) {
    return sweep(reach.step ?? 0.04, 0, reach.radius ?? 1.6);
  }
  const whole = Math.hypot(frame.halfU, frame.halfV) * 2;
  return sweep(0.04, 0, 1.6) ?? sweep(0.08, 1.6, whole);
}

const round3 = (value: number) => Number(value.toFixed(3));

/**
 * 把「床前面 / 电视旁边」翻成画面列 + 进深。
 *
 * 难点：床、炉子这些家具自己就在画面外（贴着玩家身后），不能直接拿它的世界坐标当落点——
 * 那样物件会消失。所以取「它在画面里的那一侧」作为落点列：
 *   床在画面左外 → near bed 落在画面左侧（能看见的左边那片，杂物堆顶/左地面）；
 *   电视在画面右 → near tv 落在画面右侧。
 * 这样「床前面」既贴着床那侧，又真的进画面，而不是被模型翻译成 dir:'front' 放正中。
 *
 * 侧词只微调画面列：front 就用家具自己的列；left/right 再往左/右挪一列；
 * back 交给调用方拒绝（玩家不能转身，家具背后同样看不见）。
 */
function resolveNear(
  near: string,
  side: NearSide | undefined,
  requestedDistance: number | undefined,
): { sx: number; distance: number; furnitureSide: 'left' | 'center' | 'right'; onScreen: boolean; label: string } {
  const parts = PARTS.filter((p) => p.body === near || p.id === near);
  if (!parts.length) {
    throw new PlacementError(`找不到「${near}」这件家具。用 room.list() 看可寻址的家具 id。`);
  }
  let sxSum = 0;
  let depthSum = 0;
  let samples = 0;
  let onScreen = false;
  for (const part of parts) {
    const [cx, cy, cz, w, h, d] = part.box;
    for (const dx of [-1, 1]) for (const dy of [-1, 1]) for (const dz of [-1, 1]) {
      const s = screenOf([cx + (dx * w) / 2, cy + (dy * h) / 2, cz + (dz * d) / 2]);
      if (s.visible) onScreen = true;
      if (s.depth > 0.06) { sxSum += s.x; depthSum += s.depth; samples += 1; }
    }
  }
  if (!samples) throw new PlacementError(`「${near}」离玩家太近，画面里没有它的位置。`);
  const rawSx = sxSum / samples;
  const furnitureSide = rawSx < -0.3 ? 'left' : rawSx > 0.3 ? 'right' : 'center';
  // 家具在画面外时 rawSx 可能是 -3.1，夹到 ±0.85（贴边会被切一半）
  let sx = Math.max(-0.85, Math.min(0.85, rawSx));
  if (side === 'left') sx = Math.max(-0.85, sx - 0.4);
  if (side === 'right') sx = Math.min(0.85, sx + 0.4);
  if (side === 'back') {
    throw new PlacementError(
      `「${near}背后」放不了：视角固定朝前，家具背后那块和玩家身后一样在画面外。`
      + `想放在它旁边用 {near:'${near}', side:'left'|'right'}，想更靠里用 {near:'${near}', side:'front'}。`,
    );
  }
  // 家具本身就在画面外时，别顺着它的进深（0.9米）算——那片地面在画面下缘外。
  const visibleDepth = Math.max(2.8, minDepthToSee(0));
  const distance = requestedDistance ?? (onScreen ? Math.max(visibleDepth, depthSum / samples) : visibleDepth);
  const label = `${near}-${side ?? 'front'}`;
  return { sx, distance, furnitureSide, onScreen, label };
}

/** maxSquareOn 的结果缓存：固定家具不变，算一次就够 */
const squareCache = new Map<string, number>();

/** 落点的画面信息：模型据此描述「在画面左边」，不用自己编方位词 */
function screenInfo(position: Triple, centerY: number) {
  const spot = screenOf([position[0], centerY, position[2]]);
  return {
    onScreen: spot.visible,
    screen: { x: Number(spot.x.toFixed(2)), y: Number(spot.y.toFixed(2)) },
  };
}

/** 面上的一点 → 世界坐标；support 贴面向上，mount 沿法向贴出去 */
function toWorld(
  part: PartDef,
  frame: NonNullable<ReturnType<typeof faceFrame>>,
  u: number,
  v: number,
  fp: Footprint,
  anchor: 'center' | 'bottom',
): Triple {
  const [ox, oy, oz] = frame.origin;
  const [nx, ny, nz] = frame.normal;
  const [ux, , uz] = frame.uAxis;
  const [, vy] = frame.vAxis;
  if (part.kind === 'mount') {
    // 挂在竖直面上：沿法向让出厚度的一半
    const push = fp.d / 2;
    return [
      round3(ox + ux * u + nx * push),
      round3(oy + vy * v + ny * push),
      round3(oz + uz * u + nz * push),
    ];
  }
  // 支撑面：底面贴面，中心抬高半个身高
  const lift = anchor === 'bottom' ? 0 : fp.h / 2;
  return [
    round3(ox + ux * u),
    round3(oy + (part.face === '-y' ? -fp.h / 2 : lift)),
    round3(oz + uz * u + frame.vAxis[2] * v),
  ];
}

/** 某个家具的顶面（above 用） */
function bodyTop(bodyId: string): { y: number; cx: number; cz: number } | null {
  let top: { y: number; cx: number; cz: number } | null = null;
  for (const part of PARTS) {
    if (part.body !== bodyId) continue;
    if (part.kind === 'container') continue;
    const [cx, cy, cz, , h] = part.box;
    const y = cy + h / 2;
    if (!top || y > top.y) top = { y, cx, cz };
  }
  return top;
}

/**
 * 求解一次摆放。
 * 失败时抛 PlacementError，消息里带可用尺寸，让模型知道该怎么改。
 */
export function solvePlacement(
  intent: PlacementIntent,
  fp: Footprint,
  placed: PlacedObject[] = [],
  /**
   * 物件原点在中心还是底面。
   * 组的原点必须在底面——零件的 offset 从 0 往上堆，组要是按中心放，
   * 整台风扇会被抬高半个身位。
   */
  anchor: 'center' | 'bottom' = 'center',
): Placement {
  /* ---- 相对家具：「床前面」「电视旁边」→ 该家具在画面里的那一侧 ---- */
  // 复用 dir 的可见性求解，只是方位词由家具真实位置算出来，而不是让模型猜。
  if ('near' in intent) {
    const resolved = resolveNear(intent.near, intent.side, intent.distance);
    const derived: PlacementIntent = {
      dir: 'front',
      sxOverride: resolved.sx,
      distance: resolved.distance,
      height: intent.height,
    };
    let nearSolved: Placement;
    try {
      nearSolved = solvePlacement(derived, fp, placed, anchor);
    } catch (err) {
      // 家具那一侧的地面常被杂物堆占着。别把「放不下」甩给模型让它再猜一轮——
      // 直接落到同侧可用的支撑面（左边杂物堆顶、右边电视顶、中间桌面）。
      // 用户说过：能不能放取决于空间有没有，不是平面位置；杂物上方照样能堆。
      if (!(err instanceof PlacementError)) throw err;
      const carrier = resolved.sx < -0.15 ? 'scrap.top' : resolved.sx > 0.15 ? 'tv.top' : 'desk.top';
      const part = findPart(carrier);
      if (!part || fp.w > part.box[3] - 0.04 || fp.d > part.box[5] - 0.04) throw err;
      nearSolved = solvePlacement({ on: carrier, at: 'center' }, fp, placed, anchor);
    }
    return { ...nearSolved, at: resolved.label };
  }

  /* ---- 自由方位：画面左边那片空地 ---- */
  if ('dir' in intent) {
    const dir = normalizeDirection(intent.dir);
    if (!dir) throw new PlacementError(`方位「${intent.dir}」认不出来。可用：front/back/left/right 及其组合，如 front-left。`);
    // near 已经把家具位置换算成精确画面列，直接用它，不再套固定方位词
    const spec = intent.sxOverride === undefined ? DIRECTIONS[dir] : { sx: intent.sxOverride };
    // 视角是固定朝前的第一人称：相机钉在 (0,1.5,1.9)，只能随指针轻微晃动，
    // 玩家不会「转身」。身后那 0.65 米是后墙本身，放什么都永远看不见——
    // 以前这里放行（"转身能看见"），结果就是玩家说的「房间里根本没有」。
    if (spec.behind) {
      throw new PlacementError(
        `「${intent.dir}」在玩家背后，但这间屋子的视角固定朝前、不能转身，放到背后等于消失。`
        + '想表达「最里面 / 靠前墙」用 {dir:\'front\', distance:3.4}（数越大越靠里）；'
        + '想表达「画面左侧 / 右侧」用 left / right / front-left / front-right。',
      );
    }
    const floor = findPart('floor');
    if (!floor) throw new PlacementError('地面载体缺失。');
    const frame = faceFrame(floor)!;
    const baseY = intent.height === 'eye' ? VIEW.eye[1] : intent.height === 'ceiling' ? ROOM_BOUNDS.y[1] - fp.h : 0;
    const y = baseY + (anchor === 'bottom' ? 0 : fp.h / 2);
    const centerY = baseY + fp.h / 2;

    // 进深：既要把物件放进画面，又不能穿出墙。矮东西必须往远放，
    // 否则整件掉到画面下缘外——以前默认 1.2 米，就是把东西放到玩家脚边。
    const wanted = intent.distance ?? 2.8;
    const minDepth = minDepthToSee(baseY);
    const pointOf = (sx: number, d: number) => ({
      x: VIEW.eye[0] + sx * d * TAN_HALF_H,
      z: VIEW.eye[2] - d,
    });

    const clampDepth = (sx: number): number => {
      let depth = Math.max(wanted, minDepth);
      depth = Math.min(depth, VIEW.eye[2] - ROOM_BOUNDS.z[0] - fp.d / 2 - 0.05);
      const lateral = Math.abs(sx) * TAN_HALF_H;
      if (lateral > 0.01) {
        depth = Math.min(depth, (ROOM_BOUNDS.x[1] - fp.w / 2 - 0.05) / lateral);
      }
      return depth;
    };

    const obstacles = [
      ...staticRects(floor, { ...fp, h: Math.max(fp.h, 0.4) }, frame, baseY),
      ...placedRects(floor, frame, placed.map((item) => ({ ...item, parent: item.parent ?? 'floor' }))),
    ];
    // 落点必须真的出现在画面里，否则等于没放。
    // 判可见要看**最低点**：只看中心的话，一棵 1.6 米高的树能被放到离眼 1.8 米处，
    // 中心刚好在画面下缘内、树脚却整个切在画面外——玩家看到的还是一截树冠。
    // 而且必须留在玩家点的那一侧：nearestFree 的外扩是无方向的，只要求「可见」的话，
    // 左边一被杂物堆堵死，它就会偷偷挪到画面正中——「说左边、放中间」正是玩家最烦的错位。
    const minSide = Math.abs(spec.sx) * 0.35;
    const accept = (cu: number, cv: number) => {
      const x = frame.origin[0] + cu;
      const z = frame.origin[2] + cv;
      const mid = screenOf([x, centerY, z]);
      const foot = screenOf([x, baseY, z]);
      if (!mid.visible || !foot.visible) return false;
      // 正前方（sx≈0）也得管住横向：不加限制的话，中间放不下时它会一路跑到 s.58，
      // 「正前方」变成「右前方」，玩家一看就不对。
      // 正中块常被书桌电脑占着，允许往两侧让到 0.45（视觉上仍在画面中部）；
      // 再往外就成了「说正前方、放偏到一边」，宁可直接报错。
      if (Math.abs(spec.sx) < 0.01) return Math.abs(mid.x) <= 0.45;
      return Math.sign(mid.x) === Math.sign(spec.sx) && Math.abs(mid.x) >= minSide;
    };

    // 玩家说的「左边」那块地可能被杂物堆占着。只往画面中间收 45% 就停——
    // 再往中间收就成了「说左边、放中间」，正是玩家最烦的那种错位。
    // 收不够就报错，让模型改口说实话，而不是偷偷换个地方。
    const ladders = [spec.sx, spec.sx * 0.75, spec.sx * 0.55];
    let hit: { u: number; v: number; depth: number } | null = null;
    let wantedPoint = { x: 0, z: 0 };
    for (const sx of ladders) {
      const depth = clampDepth(sx);
      const point = pointOf(sx, depth);
      const u = point.x - frame.origin[0];
      const v = point.z - frame.origin[2];
      const free = nearestFree(u, v, fp, frame, obstacles, accept);
      if (free) { hit = { ...free, depth }; wantedPoint = point; break; }
    }
    if (!hit) {
      // 这一侧放不下时，把「最近能放哪儿」算出来一起报给模型。
      // 模型看不到画面，光说「被占着」它只能瞎猜；给了横向位置，它就能
      // 一次改对，并且能如实说「左边地上被杂物堆占着，我放在中间偏左一点」。
      const wantSx = spec.sx;
      const wantPoint = pointOf(wantSx, clampDepth(wantSx));
      const near = nearestFree(
        wantPoint.x - frame.origin[0],
        wantPoint.z - frame.origin[2],
        fp,
        frame,
        obstacles,
        (cu, cv) => screenOf([frame.origin[0] + cu, centerY, frame.origin[2] + cv]).visible,
        // 粗搜整块地面：只用来回答「最近能放哪儿」，精度不重要
        { step: 0.1, radius: Math.hypot(frame.halfU, frame.halfV) * 2 },
      );
      const where = near
        ? (() => {
            const s = screenOf([frame.origin[0] + near.u, centerY, frame.origin[2] + near.v]);
            const side = s.x < -0.15 ? '画面中间偏左' : s.x > 0.15 ? '画面中间偏右' : '画面正中';
            return `最近还能放下的是${side}（横向 ${round3(s.x)}，-1 最左、+1 最右）`;
          })()
        : '那一侧整片都被占满了';
      throw new PlacementError(
        `「${dir}」那一侧的地面放不下 ${round3(fp.w)}×${round3(fp.d)}：靠那边被家具和杂物堆占着，${where}。`
        + sideCarrierHint(spec.sx, fp)
        + '别往更左/更右硬塞，也别说「贴着墙根」。',
      );
    }
    const finalPoint: Triple = [round3(frame.origin[0] + hit.u), round3(y), round3(frame.origin[2] + hit.v)];
    return {
      position: finalPoint,
      parent: 'floor',
      at: dir,
      moved: Math.abs(hit.u - (wantedPoint.x - frame.origin[0])) > 0.01
        || Math.abs(hit.v - (wantedPoint.z - frame.origin[2])) > 0.01,
      face: { w: frame.halfU * 2, d: frame.halfV * 2 },
      occupied: placed.filter((item) => !item.parent).length,
      ...screenInfo(finalPoint, centerY),
      pushedBack: hit.depth > wanted + 0.01,
    };
  }

  /* ---- 某物的正上方 ---- */
  if ('above' in intent) {
    const part = PARTS.find((item) => item.id === intent.above || item.body === intent.above);
    const top = bodyTop(intent.above);
    if (!part || !top) throw new PlacementError(`找不到「${intent.above}」这个家具。用 room.list() 看可用的部件 id。`);
    const gap = intent.height ?? 0.2;
    const [offsetX, offsetZ] = intent.offset ?? [0, 0];
    const position: Triple = [round3(top.cx + offsetX), round3(top.y + gap + fp.h / 2), round3(top.cz + offsetZ)];
    return {
      position,
      parent: part.body === intent.above ? part.id : undefined,
      at: 'above',
      moved: false,
      occupied: 0,
      pushedBack: false,
      ...screenInfo(position, position[1]),
    };
  }

  /* ---- 面上 / 内部 ---- */
  const carrierId = 'on' in intent ? intent.on : intent.in;
  const part = findPart(carrierId);
  if (!part) {
    const names = PARTS.filter((p) => p.face || p.kind === 'container').map((p) => p.id);
    throw new PlacementError(`没有「${carrierId}」这个载体。可用：${names.join(', ')}。`);
  }
  const frame = faceFrame(part);
  if (!frame) throw new PlacementError(`「${carrierId}」不能放东西，它是实体部件。`);

  const isContainer = part.kind === 'container';
  const faceY = isContainer
    ? part.box[1] - part.box[4] / 2
    : frame.origin[1] - (part.kind === 'mount' ? fp.h / 2 : 0);

  // 视角固定朝前，「身后」那块地永远不在画面里——直接拒绝，别让东西凭空消失
  if (part.id === 'floor' && intent.at === 'back') {
    throw new PlacementError(
      '「身后」在玩家背后，视角固定朝前、不能转身，放那里等于看不见。'
      + '想表达「最里面 / 靠前墙」用 at:\'front\'（或者 {dir:\'front\', distance:3.6}）；'
      + '想表达「画面左侧 / 右侧」用 at:\'left\' / at:\'right\'。',
    );
  }

  // 地面上的方位按画面算；其它家具面用它自己的面内偏移就够
  const [baseU, baseV] = intent.offset
    ?? (part.id === 'floor' && intent.at ? floorSpot(intent.at, fp, frame) : spotOffset(intent.at, part, fp));
  const obstacles = [
    ...staticRects(part, fp, frame, faceY),
    ...placedRects(part, frame, placed),
  ];

  // 地上的东西必须落在画面里，否则玩家会说「房间里根本没有」；
  // 说了哪一侧就得留在那一侧，不能靠外扩偷偷滑回正中。
  // 同 dir 分支：可见性按脚底算，不然高个子的脚会切在画面下缘外。
  const floorSide = part.id === 'floor' && intent.at ? FLOOR_SPOTS[intent.at].sx : 0;
  const floorSideFloor = Math.abs(floorSide) * 0.35;
  const floorAccept = (cu: number, cv: number) => {
    const x = frame.origin[0] + cu;
    const z = frame.origin[2] + cv;
    const mid = screenOf([x, faceY + fp.h / 2, z]);
    const foot = screenOf([x, faceY, z]);
    if (!mid.visible || !foot.visible) return false;
    // 正中同样要管住横向漂移，不然会被挤到某一侧
    if (Math.abs(floorSide) < 0.01) return Math.abs(mid.x) <= 0.45;
    return Math.sign(mid.x) === Math.sign(floorSide) && Math.abs(mid.x) >= floorSideFloor;
  };
  const accept = part.id === 'floor' ? floorAccept : undefined;

  const free = nearestFree(baseU, baseV, fp, frame, obstacles, accept);
  if (!free) {
    // 点名了某一侧却放不下：告诉模型最近能放哪儿，它才能如实改口
    const near = part.id === 'floor' && Math.abs(floorSide) >= 0.01
      ? nearestFree(baseU, baseV, fp, frame, obstacles, (cu, cv) =>
          screenOf([frame.origin[0] + cu, faceY + fp.h / 2, frame.origin[2] + cv]).visible,
        { step: 0.1, radius: Math.hypot(frame.halfU, frame.halfV) * 2 })
      : null;
    const where = near
      ? (() => {
          const s = screenOf([frame.origin[0] + near.u, faceY + fp.h / 2, frame.origin[2] + near.v]);
          const side = s.x < -0.15 ? '画面中间偏左' : s.x > 0.15 ? '画面中间偏右' : '画面正中';
          return `最近还能放下的是${side}（横向 ${round3(s.x)}，-1 最左、+1 最右）`;
        })()
      : '';
    throw new PlacementError(
      `「${part.zh}」${intent.at ? `的${intent.at}` : ''}那边放不下 ${fp.w}×${fp.d}：整面只有 ${round3(frame.halfU * 2)}×${round3(frame.halfV * 2)}，已放 ${obstacles.length} 件。`
      + (where ? `${where}。` : '')
      + (part.id === 'floor' ? sideCarrierHint(floorSide, fp) : '换小一点的，或者换别的载体。')
      + '别说「贴着墙根」，也别硬塞。',
    );
  }

  let position: Triple;
  if (isContainer) {
    // 容器：贴内底
    position = [
      round3(frame.origin[0] + frame.uAxis[0] * free.u),
      round3(part.box[1] - part.box[4] / 2 + fp.h / 2),
      round3(frame.origin[2] + frame.uAxis[2] * free.u + frame.vAxis[2] * free.v),
    ];
  } else {
    position = toWorld(part, frame, free.u, free.v, fp, anchor);
  }

  // 挂面、容器、以及按中心摆放的物件，position 本身就是中心；
  // 只有「支撑面 + 底面锚点」才要往上抬半个身高
  const centerY = part.kind === 'mount' || isContainer || anchor === 'center'
    ? position[1]
    : position[1] + fp.h / 2;

  return {
    position,
    parent: part.id,
    at: intent.at ?? 'center',
    moved: Math.abs(free.u - baseU) > 0.01 || Math.abs(free.v - baseV) > 0.01,
    face: { w: round3(frame.halfU * 2), d: round3(frame.halfV * 2) },
    occupied: obstacles.length,
    pushedBack: false,
    ...screenInfo(position, centerY),
  };
}

/**
 * 这个面上现在到底还能放多大的东西——返回最大可放方形物件的边长（米）。
 *
 * 这是给模型「事前」用的空间数据：它看不到画面，如果只告诉它桌面是 1.75×0.72，
 * 它不知道上面已经站着显示器；写完代码才发现放不下，就只能靠报错重试一轮。
 * 把「此刻的空余」直接写进地图，它第一次就能选对载体、选对尺寸。
 *
 * 算法：把面上被占的格子标出来，DP 求最大全空正方形（O(n×m)，面上最多一两万格）。
 * 返回 0 表示连 0.15 米的东西都放不下。
 */
export function maxSquareOn(partId: string, opts: { step?: number; uRange?: [number, number]; visibleOnly?: boolean } = {}): number {
  const step = opts.step ?? 0.05;
  const uRange = opts.uRange;
  const part = findPart(partId);
  if (!part) return 0;
  // 支撑面默认只算「画面里看得见」的那部分：电视顶在 x=2.72，已经出了画面右缘
  // （那里只有 x≤2.46），报了 0.95 等于让模型往画外放东西，玩家还是什么都看不到。
  // 挂面（墙）不这么算——墙面中心在画外很正常，挂上去的部分照样看得见。
  const visibleOnly = opts.visibleOnly ?? (part.kind === 'support' && part.face === '+y');
  const key = `${partId}:${step}:${uRange ? uRange.join(',') : ''}:${visibleOnly ? 1 : 0}`;
  const cached = squareCache.get(key);
  if (cached !== undefined) return cached;
  const frame = faceFrame(part);
  if (!frame) return 0;
  // h 给 0.4：和摆放时的高度过滤保持一致，立在面上的东西（显示器）才算障碍
  const probe: Footprint = { w: 0.02, d: 0.02, h: 0.4 };
  const faceY = part.kind === 'container' ? part.box[1] - part.box[4] / 2 : frame.origin[1];
  const obstacles = staticRects(part, probe, frame, faceY);

  const nx = Math.max(1, Math.round((frame.halfU * 2) / step));
  const ny = Math.max(1, Math.round((frame.halfV * 2) / step));
  const inWindow = (u: number, v: number) => {
    const x = frame.origin[0] + u;
    const z = frame.origin[2] + v;
    const depth = VIEW.eye[2] - z;
    if (depth <= 0.1) return false;
    // 地面要「看得见才算数」：视线水平，玩家脚边那一大片其实在画面下缘外，
    // 数进来只会让模型以为能放、放完玩家什么也看不见。
    if (visibleOnly && !screenOf([x, faceY, z]).visible) return false;
    if (!uRange) return true;
    // uRange 用「画面横向」表示（-1 最左、+1 最右），换算成世界 x 再比
    const sx = (x - VIEW.eye[0]) / (depth * TAN_HALF_H);
    return sx >= uRange[0] && sx <= uRange[1];
  };
  const freeAt = (u: number, v: number) => inWindow(u, v) && !obstacles.some(
    (o) => u > o.u - EPS && u < o.u + o.w + EPS && v > o.v - EPS && v < o.v + o.d + EPS,
  );

  let best = 0;
  const prev = new Int32Array(ny);
  const cur = new Int32Array(ny);
  for (let i = 0; i < nx; i += 1) {
    const u = -frame.halfU + (i + 0.5) * step;
    for (let j = 0; j < ny; j += 1) {
      const v = -frame.halfV + (j + 0.5) * step;
      if (!freeAt(u, v)) { cur[j] = 0; continue; }
      const up = prev[j];
      const left = j > 0 ? cur[j - 1] : 0;
      const diag = j > 0 ? prev[j - 1] : 0;
      cur[j] = Math.min(up, left, diag) + 1;
      if (cur[j] > best) best = cur[j];
    }
    prev.set(cur);
  }
  // 物件中心得离障碍/边缘留出半个身位，所以真正能放的边长比最长连空段短一格
  const side = Math.max(0, (best - 1) * step);
  const result = side >= 0.15 ? Number(side.toFixed(2)) : 0;
  // 固定家具不会变，同一进程里算一次就够（玩家后加的东西不参与这张表）
  squareCache.set(key, result);
  return result;
}

/** 把一件物件估成 footprint；计算与渲染共用同一套规则 */
export function footprintOf(desc: {
  kind: string; text?: string; size?: number;
  width?: number; height?: number; depth?: number;
  radius?: number; radiusBottom?: number; tube?: number; scale?: unknown;
}): Footprint {
  const scale = typeof desc.scale === 'number' ? desc.scale : 1;
  let w = 0.4;
  let d = 0.4;
  let h = 0.4;
  switch (desc.kind) {
    case 'box':
    case 'plane':
      w = desc.width ?? 0.4;
      h = desc.height ?? 0.4;
      d = desc.depth ?? 0.1;
      break;
    case 'sphere':
    case 'crystal':
      w = (desc.radius ?? 0.3) * 2;
      d = w;
      h = w;
      break;
    case 'torus':
      w = ((desc.radius ?? 0.3) + (desc.tube ?? 0.05)) * 2;
      d = w;
      h = ((desc.tube ?? 0.05) * 2);
      break;
    case 'cylinder':
    case 'cone': {
      // 圆柱/圆锥取底半径（锥顶可能收成一点，底座才是占地的部分）
      const r = desc.radiusBottom ?? desc.radius ?? 0.24;
      w = r * 2;
      d = w;
      h = desc.height ?? 0.6;
      break;
    }
    case 'text3d': {
      const size = desc.size ?? 0.5;
      h = size;
      w = Math.max(0.2, (desc.text?.length ?? 3) * size * 0.62);
      d = 0.05;
      break;
    }
    case 'group':
      // 组只声明占位体积；真实外形由零件决定
      w = desc.width ?? 0.3;
      h = desc.height ?? 0.3;
      d = desc.depth ?? 0.3;
      break;
    case 'poster':
      w = desc.width ?? 1.1;
      h = desc.height ?? 1.5;
      d = 0.05;
      break;
    default:
      w = 0.4;
      d = 0.4;
      h = 0.4;
  }
  return { w: w * scale, d: d * scale, h: h * scale };
}
