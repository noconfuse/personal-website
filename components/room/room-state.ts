'use client';

/**
 * 屋内生存状态：电力、淡水、口粮、船日志。
 * 单一客户端状态源，localStorage 持久化；房间 HUD、电脑日志、P-9 对话上下文都读它。
 */
import { useSyncExternalStore } from 'react';
import { CLUE_TEXT } from '@/lib/story-clues';
import { getRoomDate } from './room-date';
import { getMusicState } from './music-player';
import { getComputerPower } from './computer-power';
import { canReachComputer } from './pc-link';
import { getLayoutState, layoutDraw, versionLabel } from './room-layout';
import type { SceneFixedEdit, SceneLampEdit, SceneMood } from './scene-descriptors';

/** 给 P-9 的固定空间参照：它看不见画面，只能靠这份地图判断「左边/后面/头顶」 */
const ROOM_MAP_ZH = [
  '屋子 x[-3.2,3.2] y[0,2.55] z[-2.6,2.6]；玩家视点固定在 (0,1.5,1.9)，默认朝 -Z。',
  '以玩家的眼睛为准说方位：玩家「面前 / 正对着」的是 z=-2.6 那面墙（wall-back，有窗、日历、书桌、门）；玩家「身后 / 背后」的是 z=+2.6 那面墙（wall-front），画面里看不见；「左手边」是 x=-3.2（wall-left），「右手边」是 x=+3.2（wall-right，也就是 x=2.6 那侧）；头顶是 y≈2.4。',
  '注意：id 里的 back/front 是坐标命名，和玩家的感受相反——wall-back 是玩家面前的墙，wall-front 才是玩家身后的墙。玩家说「身后的墙」一律指 wall-front，不是 wall-back，更不是右边的 x=2.6。',
  '固定物：面前墙 z≈-2.6 有窗 x=-2.05、日历 x=-0.78、告示 x≈1.2 与 x≈1.9、封死的门 x≈2.15；书桌中心 (0,0.74,-2.2)，显示器 (0,1.07,-2.05)；P-9 自己 (-1.95,0,-1.85)；床 (-2.05,0,1.7) 在玩家左后方；收音机 (-2.78,0,-1.5)；顶灯 (0.05,2.01,0.35)。',
].join('\n');

const ROOM_MAP_EN = [
  'Room x[-3.2,3.2] y[0,2.55] z[-2.6,2.6]; the visitor\'s eye is fixed at (0,1.5,1.9), facing -Z.',
  'Directions from the visitor\'s eyes: "in front / facing" = the wall at z=-2.6 (wall-back, with window, calendar, desk, door); "behind" = the wall at z=+2.6 (wall-front), out of view; "on the left" = x=-3.2 (wall-left), "on the right" = x=+3.2 (wall-right, the x=2.6 side); overhead = y near 2.4.',
  'Careful: the id suffix back/front follows coordinates, NOT the visitor\'s feelings — wall-back is the wall the visitor faces, wall-front is the wall behind them. When the visitor says "the wall behind me", that always means wall-front, never wall-back and never the right-side x=2.6 wall.',
  'Fixed landmarks: front-facing wall z≈-2.6 has a window at x=-2.05, a calendar at x=-0.78, notices at x≈1.2 and x≈1.9, a sealed door at x≈2.15; desk center (0,0.74,-2.2), monitor (0,1.07,-2.05); P-9 at (-1.95,0,-1.85); bed (-2.05,0,1.7) behind the visitor on the left; radio (-2.78,0,-1.5); ceiling bulb (0.05,2.01,0.35).',
].join('\n');

export type LocalizedText = { zh: string; en: string };
export type RoomLogKind = 'day' | 'boat' | 'choice' | 'power' | 'robot';

export type RoomWorld = {
  door: 'locked' | 'open';
  safe: 'locked' | 'open';
  safeCodeKnown: boolean;
  key: 'missing' | 'held' | 'used';
  drawer: 'closed' | 'open';
  radio: 'silent' | 'tuned';
  fuse: 'missing' | 'held' | 'installed';
  computerOn: boolean;
  discovered: string[];
};

export type RoomEventKind = 'inspect' | 'interact' | 'attempt' | 'discover' | 'system' | 'control';
export type RoomEvent = {
  id: string;
  at: string;
  kind: RoomEventKind;
  target: string;
  detail: LocalizedText;
};

export type RoomLogEntry = {
  id: string;
  day: string;
  kind: RoomLogKind;
  title: LocalizedText;
  detail: LocalizedText;
};

export type BoatChoice = 'keep' | 'chargeRoom' | 'chargeRobot';

export type RoomState = {
  version: 1;
  /** 最近一次结算过的屋内日期 */
  lastDay: string;
  /** 电量百分比 0~100 */
  power: number;
  /** 淡水，升 */
  water: number;
  /** 口粮，份 */
  food: number;
  /** 船来过多少次 */
  boatVisits: number;
  /** 分给邻居多少次 */
  shared: number;
  /** 距离下一次船还有几天 */
  daysSinceBoat: number;
  /** 房间的坐标串：分享出去后，别人打开链接就是一次信号 */
  beacon: string;
  /** 被外人循着坐标找到过多少次（服务端计数，按 IP 去重） */
  outsideSignals: number;
  /** 留下的作品数：手稿、程序、换过的风格都算 */
  works: number;
  /** 顶灯当前档位，0~2 */
  lightLevel: number;
  /** 陪护机是否开机 */
  robotOn: boolean;
  /** 船带来的那份额外补给还没决定怎么处理 */
  pendingChoice: { day: string } | null;
  /** 最近一次发出信号的屋内日期 */
  lastSignalDay: string;
  /** 关注打卡记在哪一天；跨天自动清零次数 */
  followChargeDay: string;
  /** 当天已打卡充电几次，0~5 */
  followChargeCount: number;
  /** 物件与线索状态：门、保险箱、钥匙、抽屉、收音机等 */
  world: RoomWorld;
  /** 最近的关键操作事件，给 P-9 判断玩家刚刚做了什么 */
  events: RoomEvent[];
  logs: RoomLogEntry[];
};

const STORAGE_KEY = 'luma.room.state.v1';
/** 与 /api/signal 的 token 校验保持一致 */
const TOKEN_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
/** 低于这个值：顶灯只能开到微光 */
export const POWER_LOW = 12;
/** 低于这个值：机器人不动、不说，灯全灭 */
export const POWER_CRITICAL = 5;
const MAX_LOGS = 40;
const MAX_EVENTS = 12;
/** 关注打卡：每天最多 5 次，每次回电 12%；次日自动重新计数 */
export const MAX_FOLLOW_CHARGES = 5;
export const FOLLOW_CHARGE_AMOUNT = 12;
/** 窗台内侧的刻痕数量：一道一次船来访 */
export const INITIAL_BOAT_VISITS = 47;

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function dayNumber(key: string): number {
  const parts = key.split('-').map(Number);
  if (parts.length !== 3 || parts.some((value) => !Number.isFinite(value))) return NaN;
  return Math.floor(Date.UTC(parts[0], parts[1] - 1, parts[2]) / DAY_MS);
}

function keyFromDayNumber(value: number): string {
  const date = new Date(value * DAY_MS);
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

function log(
  day: string,
  kind: RoomLogKind,
  title: LocalizedText,
  detail: LocalizedText,
): RoomLogEntry {
  return {
    id: `${day}-${kind}-${Math.random().toString(36).slice(2, 8)}`,
    day,
    kind,
    title,
    detail,
  };
}

function prependLog(logs: RoomLogEntry[], entry: RoomLogEntry): RoomLogEntry[] {
  return [entry, ...logs].slice(0, MAX_LOGS);
}

function createInitialWorld(): RoomWorld {
  return {
    door: 'locked',
    safe: 'locked',
    safeCodeKnown: false,
    key: 'missing',
    drawer: 'closed',
    radio: 'silent',
    fuse: 'missing',
    // 桌上那台机器默认是开着的：屏幕亮着，读数就得说它开着。
    // 关机只在本次访问里生效，刷新回来又是一台开着的旧机器。
    computerOn: true,
    discovered: [],
  };
}

function prependEvent(events: RoomEvent[], entry: RoomEvent): RoomEvent[] {
  return [entry, ...events].slice(0, MAX_EVENTS);
}

/** 生成房间坐标：8 位以上的随机串，符合 /api/signal 的 token 格式 */
function createBeacon(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return `p9-${Array.from(bytes, (byte) => byte.toString(36).padStart(2, '0')).join('')}`;
}

function createInitialState(): RoomState {
  const today = getRoomDate();
  return {
    version: 1,
    lastDay: today.key,
    power: 41,
    water: 18,
    food: 12,
    // 从窗台刻痕起算，不在日志里另造一个数字
    boatVisits: INITIAL_BOAT_VISITS,
    shared: 2,
    // 让下一次翻日就能见到船；屋里的故事从「船刚走」开始
    daysSinceBoat: 0,
    beacon: createBeacon(),
    outsideSignals: 0,
    works: 0,
    lightLevel: 1,
    robotOn: false,
    pendingChoice: { day: today.key },
    lastSignalDay: '',
    followChargeDay: '',
    followChargeCount: 0,
    world: createInitialWorld(),
    events: [],
    logs: [
      log(
        today.key,
        'boat',
        { zh: '船来过', en: 'The boat came' },
        {
          zh: `补给搬进屋了：淡水、口粮，还有一小块电池。窗台刻痕已经到 ${INITIAL_BOAT_VISITS} 道；多出来的那一份，还没决定怎么处理。`,
          en: `Supplies are inside: water, rations and a small cell. The sill has ${INITIAL_BOAT_VISITS} scratches now; the extra share is still waiting for a decision.`,
        },
      ),
      log(
        today.key,
        'day',
        { zh: '配给簿启用', en: 'Ration book opened' },
        {
          zh: '从今天起，屋里每天记一次账。日历撕一页，水少一升半，口粮少一份。',
          en: 'From today the room keeps an account. One page torn, 1.5 L of water gone, one ration gone.',
        },
      ),
    ],
  };
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? value as T : fallback;
}

function normalizeWorld(input: unknown): RoomWorld {
  const base = createInitialWorld();
  if (!input || typeof input !== 'object') return base;
  const data = input as Partial<RoomWorld>;
  return {
    door: pickEnum(data.door, ['locked', 'open'] as const, base.door),
    safe: pickEnum(data.safe, ['locked', 'open'] as const, base.safe),
    safeCodeKnown: Boolean(data.safeCodeKnown),
    key: pickEnum(data.key, ['missing', 'held', 'used'] as const, base.key),
    drawer: pickEnum(data.drawer, ['closed', 'open'] as const, base.drawer),
    radio: pickEnum(data.radio, ['silent', 'tuned'] as const, base.radio),
    fuse: pickEnum(data.fuse, ['missing', 'held', 'installed'] as const, base.fuse),
    // 不沿用上次的开关状态：新一次访问屏幕就是亮的，账本必须跟屏幕一致
    computerOn: true,
    discovered: Array.isArray(data.discovered)
      ? data.discovered.filter((item): item is string => typeof item === 'string').slice(0, 40)
      : [],
  };
}

function normalizeEvents(input: unknown): RoomEvent[] {
  if (!Array.isArray(input)) return [];
  const kinds: RoomEventKind[] = ['inspect', 'interact', 'attempt', 'discover', 'system', 'control'];
  return input.slice(0, MAX_EVENTS).map((item, index) => {
    if (!item || typeof item !== 'object') return null;
    const data = item as Partial<RoomEvent>;
    const detail = data.detail as Partial<LocalizedText> | undefined;
    if (typeof data.target !== 'string' || !detail || typeof detail.zh !== 'string' || typeof detail.en !== 'string') return null;
    return {
      id: typeof data.id === 'string' ? data.id : `event-${index}`,
      at: typeof data.at === 'string' ? data.at : getRoomDate().key,
      kind: pickEnum(data.kind, kinds, 'inspect'),
      target: data.target,
      detail: { zh: detail.zh, en: detail.en },
    };
  }).filter((item): item is RoomEvent => Boolean(item));
}

function normalize(input: unknown): RoomState | null {
  if (!input || typeof input !== 'object') return null;
  const data = input as Partial<RoomState>;
  if (data.version !== 1 || typeof data.lastDay !== 'string') return null;
  const today = getRoomDate();
  return {
    version: 1,
    lastDay: data.lastDay,
    power: clamp(Number(data.power) || 0, 0, 100),
    water: clamp(Number(data.water) || 0, 0, 999),
    food: clamp(Number(data.food) || 0, 0, 999),
    // 旧存档里起算值曾写成 7，这里统一抬到窗台刻痕的 47
    boatVisits: Math.max(INITIAL_BOAT_VISITS, Math.floor(Number(data.boatVisits) || 0)),
    shared: Math.max(0, Math.floor(Number(data.shared) || 0)),
    daysSinceBoat: clamp(Math.floor(Number(data.daysSinceBoat) || 0), 0, 2),
    // 旧存档没有坐标：补一个，不影响原有剧情进度
    beacon: typeof (data as { beacon?: unknown }).beacon === 'string'
      && TOKEN_PATTERN.test((data as { beacon: string }).beacon)
      ? (data as { beacon: string }).beacon
      : createBeacon(),
    outsideSignals: Math.max(0, Math.floor(Number((data as { outsideSignals?: unknown }).outsideSignals) || 0)),
    works: Math.max(0, Math.floor(Number((data as { works?: unknown }).works) || 0)),
    lightLevel: clamp(Number(data.lightLevel) || 0, 0, 2),
    robotOn: Boolean(data.robotOn),
    pendingChoice: data.pendingChoice && typeof data.pendingChoice.day === 'string' ? { day: data.pendingChoice.day } : null,
    lastSignalDay: typeof (data as { lastSignalDay?: unknown }).lastSignalDay === 'string'
      ? (data as { lastSignalDay: string }).lastSignalDay : '',
    // 旧存档只充过一次：把那一次记在它原来的日子上，换天自动重新计数
    followChargeDay: typeof (data as { followChargeDay?: unknown }).followChargeDay === 'string'
      ? (data as { followChargeDay: string }).followChargeDay
      : typeof (data as { lastSignalDay?: unknown }).lastSignalDay === 'string'
        ? (data as { lastSignalDay: string }).lastSignalDay : '',
    followChargeCount: typeof (data as { followChargeCount?: unknown }).followChargeCount === 'number'
      ? clamp(Math.floor(Number((data as { followChargeCount: number }).followChargeCount) || 0), 0, MAX_FOLLOW_CHARGES)
      : ((data as { followCharged?: unknown }).followCharged === true
        || Boolean((data as { lastSignalDay?: unknown }).lastSignalDay)) ? 1 : 0,
    world: normalizeWorld((data as { world?: unknown }).world),
    events: normalizeEvents((data as { events?: unknown }).events),
    logs: Array.isArray(data.logs) ? data.logs.slice(0, MAX_LOGS) : [
      log(today.key, 'day', { zh: '账本重新打开', en: 'The ledger is open again' }, { zh: '旧记录没能读出来。', en: 'The old entries could not be read.' }),
    ],
  };
}

const serverSnapshot = createInitialState();
let snapshot: RoomState = serverSnapshot;
let loaded = false;
/** 上一次写入时是否断电，用来只在跨越阈值那一刻记一笔，不重复刷屏 */
let lastCritical: boolean | null = null;
const listeners = new Set<() => void>();

function commit(next: RoomState): void {
  const nowCritical = next.power <= POWER_CRITICAL;
  // 只在真正跨越 5% 时记账；首次初始化（lastCritical 为 null）不记，免得每次开页面都写「来电了」
  if (lastCritical !== null && nowCritical !== lastCritical) {
    const day = getRoomDate().key;
    const entry = nowCritical
      ? log(day, 'power',
          { zh: '灯灭了', en: 'The lights went out' },
          { zh: '灯闪了两下，灭了。配电箱的小灯还亮着。', en: 'The lamp flickered twice and died. The little light on the breaker still glows.' })
      : log(day, 'power',
          { zh: '来电了', en: 'Power is back' },
          { zh: '配电箱嗡了一声，屋子重新亮起来。', en: 'The breaker hummed and the room lit up again.' });
    next = { ...next, logs: prependLog(next.logs, entry) };
  }
  lastCritical = nowCritical;
  snapshot = next;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 隐私模式或存储写满：状态只保留在当前页，不影响房间继续运行
  }
  listeners.forEach((listener) => listener());
  window.dispatchEvent(new CustomEvent('room:state', { detail: next }));
}

/** 页面挂载后调用一次；重复调用不会重复结算 */
export function initRoomState(): void {
  if (typeof window === 'undefined' || loaded) return;
  loaded = true;
  let stored: RoomState | null = null;
  try {
    stored = normalize(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    stored = null;
  }
  snapshot = stored ?? createInitialState();
  syncRoomDay();
  listeners.forEach((listener) => listener());
  window.dispatchEvent(new CustomEvent('room:state', { detail: snapshot }));
}

export function subscribeRoomState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getRoomState(): RoomState {
  return snapshot;
}

export function useRoomState(): RoomState {
  return useSyncExternalStore(subscribeRoomState, getRoomState, () => serverSnapshot);
}

/** 跨过屋内日期时结算消耗和船期；一次最多补 30 天，防止长期不进屋后日志爆炸 */
export function syncRoomDay(now: Date = new Date()): void {
  const date = getRoomDate(now);
  const state = snapshot;
  if (!loaded || state.lastDay === date.key) return;

  const from = dayNumber(state.lastDay);
  const to = dayNumber(date.key);
  if (!Number.isFinite(from) || to <= from) {
    commit({ ...state, lastDay: date.key });
    return;
  }

  let next = state;
  const count = Math.min(to - from, 30);
  for (let i = 1; i <= count; i += 1) {
    next = advanceOneDay(next, keyFromDayNumber(from + i));
  }
  next = { ...next, lastDay: date.key };
  if (to - from > 30) {
    next.logs = prependLog(next.logs, log(
      date.key,
      'day',
      { zh: '断了很多天', en: 'Many days missing' },
      { zh: '只补记了最近 30 天的账。更早的日子，账本上没有位置了。', en: 'Only the last 30 days could be settled. The earlier pages are gone.' },
    ));
  }
  commit(next);
}

function advanceOneDay(state: RoomState, day: string): RoomState {
  const drain = round(1.2 + (state.lightLevel > 0 ? state.lightLevel * 0.4 : 0) + (state.robotOn ? 1.4 : 0) + layoutDraw() * 24);
  let next: RoomState = {
    ...state,
    water: round(Math.max(0, state.water - 1.5)),
    food: Math.max(0, state.food - 1),
    power: round(Math.max(0, state.power - drain)),
    daysSinceBoat: state.daysSinceBoat + 1,
    logs: prependLog(state.logs, log(
      day,
      'day',
      { zh: '又过一天', en: 'Another day' },
      {
        zh: `主人消耗淡水 1.5L、口粮 1 份；待机与照明耗电 ${drain}%。`,
        en: `Fresh water -1.5 L, rations -1; standby and lighting used ${drain}% power.`,
      },
    )),
  };

  if (next.daysSinceBoat >= 3) {
    next = {
      ...next,
      water: round(next.water + 4.5),
      food: next.food + 3,
      power: round(Math.min(100, next.power + 6)),
      boatVisits: next.boatVisits + 1,
      daysSinceBoat: 0,
      pendingChoice: { day },
      logs: prependLog(next.logs, log(
        day,
        'boat',
        { zh: '船来过', en: 'The boat came' },
        {
          zh: '补给 +4.5L 淡水、+3 份口粮、+6% 电量。还有一份额外补给，等一个人来决定。',
          en: 'Supplies: +4.5 L water, +3 rations, +6% power. One extra share is waiting for a decision.',
        },
      )),
    };
    if (next.boatVisits === INITIAL_BOAT_VISITS + 1) {
      next = {
        ...next,
        logs: prependLog(next.logs, log(
          day,
          'boat',
          { zh: '第 48 次船', en: 'The 48th boat' },
          {
            zh: '天台上没有人。P-9 还是把灯亮着。',
            en: 'There was no one on the roof. P-9 kept the light on.',
          },
        )),
      };
    }
  }
  return next;
}

/** 断电（≤5%）：P-9 与电脑都停机，只保留不依赖屋内电的信号通道 */
export function canOperateRobot(): boolean {
  return snapshot.power > POWER_CRITICAL;
}

export function canUseComputer(): boolean {
  return snapshot.power > POWER_CRITICAL;
}

/** 今天还能打卡充电几次：按屋内日期算，跨天自动满额 */
export function followChargesLeft(state: RoomState = snapshot): number {
  const today = getRoomDate().key;
  const used = state.followChargeDay === today ? state.followChargeCount : 0;
  return Math.max(0, MAX_FOLLOW_CHARGES - used);
}

/**
 * 关注公众号打卡回电：每天最多 5 次，每次 12%。
 * 「我关注了」在浏览器里无法验证，按天给固定次数，当作每日打卡；持续供电仍主要靠分享坐标带来的真实访客回电和船的补给。
 * 返回 true 表示这次真的充了电，UI 据此决定要不要亮灯、怎么提示。
 */
export function recordSignal(): boolean {
  if (!loaded || followChargesLeft() <= 0) return false;
  const day = getRoomDate().key;
  const state = snapshot;
  const used = state.followChargeDay === day ? state.followChargeCount : 0;
  commit({
    ...state,
    lastSignalDay: day,
    followChargeDay: day,
    followChargeCount: used + 1,
    shared: state.shared + 1,
    power: round(Math.min(100, state.power + FOLLOW_CHARGE_AMOUNT)),
    logs: prependLog(state.logs, log(
      day,
      'choice',
      { zh: '信号发出', en: 'Signal sent' },
      {
        zh: `关注打卡。配电箱回电 12%，今天第 ${used + 1}/${MAX_FOLLOW_CHARGES} 次。`,
        en: `Check-in. The breaker returned 12% — ${used + 1}/${MAX_FOLLOW_CHARGES} today.`,
      },
    )),
  });
  return true;
}

/**
 * 房主打开页面时把服务端的信号数读回来。
 * 只认增长——服务端去重后计数只会上升，本地取最大值可避免多标签页互相覆盖。
 */
export function recordOutsideSignals(count: number): void {
  if (!loaded || !Number.isFinite(count) || count <= 0) return;
  const value = Math.floor(count);
  if (value <= snapshot.outsideSignals) return;
  const gained = value - snapshot.outsideSignals;
  const added = Math.max(0, Math.min(100 - snapshot.power, gained * 10));
  commit({
    ...snapshot,
    outsideSignals: value,
    power: round(snapshot.power + added),
    logs: prependLog(snapshot.logs, log(
      getRoomDate().key,
      'choice',
      { zh: '有人循着坐标来过', en: 'Someone followed the coordinates' },
      {
        zh: `屋外有人打开了这间屋子的链接，共 ${value} 次。配电箱回电 ${round(added)}%。`,
        en: `Someone outside opened this room's link — ${value} times so far. The breaker returned ${round(added)}% power.`,
      },
    )),
  });
  if (gained > 0) window.dispatchEvent(new CustomEvent('room:signal-gained', { detail: { gained, total: value } }));
}

/**
 * 记下一件作品（手稿、程序、场景改造）。
 * 创造本身不发电——物件反而通过 draw 增加耗电；只有船和真正的外界访客会回电。
 * key 用来去重——同一个程序反复写不算新作品。
 */
export function recordWork(key: string, detail: LocalizedText): void {
  if (!loaded || !key) return;
  const marker = `work:${key}`;
  if (snapshot.world.discovered.includes(marker)) return;
  const works = snapshot.works + 1;
  commit({
    ...snapshot,
    works,
    world: {
      ...snapshot.world,
      discovered: [...snapshot.world.discovered, marker].slice(0, 40),
    },
    logs: prependLog(snapshot.logs, log(
      getRoomDate().key,
      'choice',
      { zh: '屋里多了一样东西', en: 'Something new in the room' },
      detail,
    )),
  });
}

export function maxLightLevel(): number {
  if (snapshot.power <= POWER_CRITICAL) return 0;
  if (snapshot.power <= POWER_LOW) return 0.3;
  return 2;
}

export function isLowPower(): boolean {
  return snapshot.power <= POWER_LOW;
}

/** 每次明确动作都扣一点电；低电量时顺手把灯压回可用档位 */
export function consumePower(amount: number, reason?: LocalizedText): void {
  const value = Number(amount);
  if (!loaded || !Number.isFinite(value) || value <= 0) return;
  let next: RoomState = {
    ...snapshot,
    power: round(Math.max(0, snapshot.power - value)),
    lightLevel: round(Math.min(snapshot.lightLevel, maxLightLevel())),
  };
  if (reason && value >= 1) {
    next.logs = prependLog(next.logs, log(
      getRoomDate().key,
      'power',
      { zh: '电力记录', en: 'Power note' },
      {
        zh: `${reason.zh}：耗电 ${round(value)}%。`,
        en: `${reason.en}: ${round(value)}% power used.`,
      },
    ));
  }
  commit(next);
}

/** 每 30 秒一次的待机耗电；不写日志，避免把补给记录冲掉 */
export function tickPowerUsage(): void {
  if (!loaded) return;
  const state = snapshot;
  const idle = 0.04 + state.lightLevel * 0.05 + (state.robotOn ? 0.08 : 0) + layoutDraw() / 120;
  const clampedLight = Math.min(state.lightLevel, maxLightLevel());
  const next = {
    ...state,
    power: round(Math.max(0, state.power - idle)),
    lightLevel: round(clampedLight),
  };
  commit(next);
}

export function setLightLevel(level: number): void {
  if (!loaded) return;
  const value = round(clamp(Number(level) || 0, 0, maxLightLevel()));
  const changed = Math.abs(value - snapshot.lightLevel) > 0.001;
  commit({ ...snapshot, lightLevel: value });
  if (changed) consumePower(0.25 + value * 0.2);
}

export function setRobotOnline(on: boolean): void {
  if (!loaded) return;
  commit({ ...snapshot, robotOn: Boolean(on) });
  if (on) consumePower(1.2);
}

/** 更新物件/线索状态；只改传入的字段 */
export function setWorldState(patch: Partial<RoomWorld>): void {
  if (!loaded) return;
  commit({ ...snapshot, world: { ...snapshot.world, ...patch } });
}

/** 记录一次关键操作，P-9 会把它当作“刚刚发生的事” */
export function recordRoomEvent(kind: RoomEventKind, target: string, detail: LocalizedText): void {
  if (!loaded) return;
  const entry: RoomEvent = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    at: getRoomDate().key,
    kind,
    target,
    detail,
  };
  commit({ ...snapshot, events: prependEvent(snapshot.events, entry) });
}

/** 首次发现某条线索时记账；重复查看不会刷屏 */
export function markDiscovered(key: string, detail?: LocalizedText): void {
  if (!loaded || snapshot.world.discovered.includes(key)) return;
  const world = { ...snapshot.world, discovered: [...snapshot.world.discovered, key].slice(0, 40) };
  const resolved = detail ?? CLUE_TEXT[key] ?? { zh: key, en: key };
  const entry: RoomEvent = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    at: getRoomDate().key,
    kind: 'discover',
    target: key,
    detail: resolved,
  };
  commit({ ...snapshot, world, events: prependEvent(snapshot.events, entry) });
}

/** 船留下的额外补给：留给自己 / 给房屋充电 / 给 P-9 充电（分享走独立信号） */
export function applyBoatChoice(choice: BoatChoice): void {
  const pending = snapshot.pendingChoice;
  if (!loaded || !pending) return;
  const state = snapshot;
  const pendingDay = pending.day;
  let next: RoomState = { ...state, pendingChoice: null, logs: state.logs.slice() };
  if (choice === 'keep') {
    next.water = round(next.water + 1.5);
    next.food = next.food + 1;
    next.logs = prependLog(next.logs, log(
      pendingDay,
      'choice',
      { zh: '留给自己', en: 'Kept for us' },
      { zh: '多出来的淡水 1.5L 和 1 份口粮，进了屋里的柜子。', en: 'The extra 1.5 L of water and one ration went into the cupboard.' },
    ));
  } else if (choice === 'chargeRoom') {
    next.power = round(Math.min(100, next.power + 24));
    next.logs = prependLog(next.logs, log(
      pendingDay,
      'choice',
      { zh: '给房屋充电', en: 'Charged the room' },
      { zh: '备用电池接进屋里的配电箱。电量 +24%，顶灯和电脑还能再撑几天。', en: 'The spare cell went into the room’s distribution box. Power +24%; the lamp and computer can hold out a few more days.' },
    ));
  } else {
    next.power = round(Math.min(100, next.power + 18));
    next.logs = prependLog(next.logs, log(
      pendingDay,
      'choice',
      { zh: '给 P-9 充电', en: 'Charged P-9' },
      { zh: '电池接上了陪护机的胸腔接口。电量 +18%。主人少喝一口，机器多亮一会儿。', en: 'The cell went into P-9’s chest port. Power +18%. The master drinks less; the machine stays awake longer.' },
    ));
  }
  commit(next);
}

export type RoomContext = {
  day: string;
  power: number;
  water: number;
  food: number;
  boatVisits: number;
  shared: number;
  /** 外人循着坐标来过多少次 */
  outsideSignals: number;
  /** 留下的作品数 */
  works: number;
  /** 今天还剩几次关注打卡回电 */
  followChargesLeft: number;
  /** 玩家让 P-9 加进屋里的物件每小时耗电 */
  sceneDraw: number;
  /** 当前场景改造的物件清单（只给前几件看）；P-9 按 id 做增量补丁，旧物件自动保留 */
  sceneObjects?: Array<{ id: string; kind: string; text?: string; color?: string; position: number[] }>;
  /** 固定结构的当前表面状态，P-9 按 id 改墙/窗/门 */
  sceneFixed?: SceneFixedEdit[];
  /** 原有灯具的当前状态，P-9 按 id 改灯本身而不是加新灯 */
  sceneLamps?: SceneLampEdit[];
  /** 物件总数与全部 id：服务端预检靠它判断「物件太多」，不塞进提示词 */
  sceneObjectCount?: number;
  sceneObjectIds?: string[];
  sceneAnimIds?: string[];
  /** 当前整体氛围预设 */
  sceneMood?: SceneMood;
  /** 当前生效的版本号，如 v9；没有生效版本时不传 */
  sceneVersion?: string;
  /** 存档里一共有几版 */
  sceneVersionCount?: number;
  /** 当前停在玩家退回的旧版上，而不是最新版 */
  sceneReverted?: boolean;
  /** 固定空间参照；P-9 看不见画面，靠它判断左右前后 */
  sceneMap?: string;
  lightLevel: number;
  /** 顶灯现在最多能到几档：没电是 0，低电 0.3，正常 2 */
  lightMax: number;
  robotOn: boolean;
  pendingChoice: boolean;
  world: {
    door: RoomWorld['door'];
    safe: RoomWorld['safe'];
    safeCodeKnown: boolean;
    key: RoomWorld['key'];
    drawer: RoomWorld['drawer'];
    radio: RoomWorld['radio'];
    fuse: RoomWorld['fuse'];
    computerOn: boolean;
    discovered: string[];
  };
  events: Array<{ at: string; kind: RoomEventKind; target: string; detail: string }>;
  /** 更早的事件压缩成一行，避免长会话把上下文撑长 */
  eventSummary?: string;
  logs: Array<{ day: string; title: string; detail: string }>;
  /** 桌上那台电脑的实时状态：P-9 答「现在在放什么」时要看这个 */
  pc?: { musicPlaying: boolean; track?: string; artist?: string; tracks: number; battery: number; link: boolean; volume: number };
};

/** 给 P-9 的对话上下文：只摘最近几条，避免把提示词撑长 */
export function getRoomContext(locale: 'zh' | 'en'): RoomContext {
  const state = snapshot;
  const layout = getLayoutState();
  const active = layout.versions.find((item) => item.id === layout.activeId) ?? null;
  const older = state.events.slice(8);
  const counts = new Map<string, number>();
  older.forEach((event) => {
    const key = `${event.kind}:${event.target}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  });
  const parts = Array.from(counts.entries()).slice(0, 6).map(([key, count]) => {
    const target = key.split(':')[1] ?? key;
    return `${target}×${count}`;
  });
  const eventSummary = parts.length
    ? `${locale === 'zh' ? '更早' : 'Earlier'}：${parts.join(locale === 'zh' ? '、' : ', ')}`
    : undefined;
  return {
    day: state.lastDay,
    power: round(state.power),
    water: round(state.water),
    food: state.food,
    boatVisits: state.boatVisits,
    shared: state.shared,
    outsideSignals: state.outsideSignals,
    works: state.works,
    followChargesLeft: followChargesLeft(state),
    sceneDraw: round(layoutDraw()),
    sceneFixed: active?.edits ?? [],
    sceneLamps: active?.lamps ?? [],
    sceneMood: active?.mood,
    sceneVersion: active ? versionLabel(layout, active) : undefined,
    sceneVersionCount: layout.versions.length,
    sceneReverted: Boolean(active && layout.versions[0] && active.id !== layout.versions[0].id),
    sceneMap: locale === 'zh' ? ROOM_MAP_ZH : ROOM_MAP_EN,
    sceneObjects: active?.objects.slice(0, 20).map((item) => ({
      id: item.id,
      kind: item.kind,
      text: item.text,
      color: item.color,
      position: item.position,
    })),
    sceneObjectCount: active?.objects.length ?? 0,
    sceneObjectIds: active?.objects.map((item) => item.id) ?? [],
    sceneAnimIds: active?.animations.map((item) => item.id) ?? [],
    lightLevel: state.lightLevel,
    lightMax: maxLightLevel(),
    robotOn: state.robotOn,
    pendingChoice: Boolean(state.pendingChoice),
    world: {
      door: state.world.door,
      safe: state.world.safe,
      safeCodeKnown: state.world.safeCodeKnown,
      key: state.world.key,
      drawer: state.world.drawer,
      radio: state.world.radio,
      fuse: state.world.fuse,
      computerOn: state.world.computerOn,
      discovered: state.world.discovered.slice(),
    },
    events: state.events.slice(0, 8).map((event) => ({
      at: event.at,
      kind: event.kind,
      target: event.target,
      detail: locale === 'en' ? event.detail.en : event.detail.zh,
    })),
    eventSummary,
    pc: (() => {
      const music = getMusicState();
      const track = music.tracks[music.index];
      return {
        musicPlaying: music.playing,
        track: track?.title,
        artist: track?.artist,
        tracks: music.tracks.length,
        battery: Math.round(getComputerPower()),
        link: canReachComputer(),
        volume: Math.round(music.volume * 100),
      };
    })(),
    logs: state.logs.slice(0, 8).map((entry) => ({
      day: entry.day,
      title: locale === 'en' ? entry.title.en : entry.title.zh,
      detail: locale === 'en' ? entry.detail.en : entry.detail.zh,
    })),
  };
}
