/**
 * 房间空间参照：边界、视点、方位说法、P-9 身体锚点。
 *
 * 「哪些地方能放东西」已经交给 lib/scene-manifest 的 Part 表，
 * 「坐标怎么算」交给 lib/placement-solver。这里只保留两件事：
 * 怎么把玩家的方位话讲清楚，以及怎么给 P-9 穿戴。
 * 不再维护手写的坐标清单——那张表迟早会和真实几何对不上。
 */
import type { Locale } from '@/config/site';
import { ROOM_BOUNDS, VIEW, carrierIndexText, carriers, furnitureBearingText, viewText } from './scene-manifest';
import { maxSquareOn } from './placement-solver';

export type Triple = [number, number, number];
const at = (v: Triple): string => `(${v.join(',')})`;

export { ROOM_BOUNDS };
export const ROOM_EYE: Triple = VIEW.eye;
export const OVERHEAD_Y = 2.4;

/** 玩家视角对应的墙 id。注意 id 的 back/front 是坐标命名，与玩家感受相反。 */
export const WALLS = {
  facing: { id: 'wall-back', axis: 'z=-2.6' },
  behind: { id: 'wall-front', axis: 'z=+2.6' },
  left: { id: 'wall-left', axis: 'x=-3.2' },
  right: { id: 'wall-right', axis: 'x=+3.2', body: 'x=2.6' },
} as const;

/** P-9 身体锚点：局部坐标以节点自身为原点，y 向上、+z 是它正面 */
export const ROBOT_BODY = {
  'robot-body': { size: [0.44, 0.62, 0.3] as Triple, shoulder: [0.22, 0.31, 0] as Triple, base: [0, -0.31, 0] as Triple },
  'robot-head': { size: [0.34, 0.26, 0.3] as Triple, top: [0, 0.13, 0] as Triple },
  'robot-visor': { faceZ: 0.16 },
  'robot-antenna': { root: [0.11, 0.28, -0.02] as Triple },
} as const;

/** 穿戴示例：模型照抄就能把新几何体挂到身体节点上 */
const WEAR = {
  hat: "room.add(room.cone({radiusBottom:0.22,height:0.34,color:'#c00',attach:'robot-head',position:[0,0.2,0]}))",
  scarf: "room.add(room.torus({radius:0.2,tube:0.05,color:'#c00',attach:'robot-body',position:[0,0.28,0]}))",
} as const;

function bounds(): string {
  const x = ROOM_BOUNDS.x;
  const y = ROOM_BOUNDS.y;
  const z = ROOM_BOUNDS.z;
  return `x[${x[0]},${x[1]}] y[${y[0]},${y[1]}] z[${z[0]},${z[1]}]`;
}

/**
 * 玩家口语方位。这里只负责「哪边是哪边」，不给坐标——
 * 真要按方位放东西，用 {dir:'front-left', distance:2.4}，求解器会算。
 * 方位一律按**画面**说，不按世界坐标轴：世界 -X 在玩家正侧面，转头才看得见。
 */
function zones(zh: boolean): string {
  if (zh) {
    return [
      '方位速查（按画面算，不按世界坐标轴）：',
      '「面前 / 正对」= 画面中央，往里 z 变小。「左手边」= 画面左半边（世界 x 变小只是它的近似）；「右手边」= 画面右半边。别把「左手边」当成世界 -X——那是玩家正侧面，要转 90° 才看得见。',
      `**玩家不能转身**：视角固定朝前，背后只有 0.65 米后墙，「身后 / 背后」放什么都看不见，back / back-left / back-right 求解器直接报错。想表达「屋里更深的地方」就把 front 的 distance 调大（3.4~4.2 已贴前墙）。`,
      `站在地上的东西只能放在 z<-1.5 那片（离眼 3.4 米以外），再往前就掉出画面下缘；桌面高度（y≈0.77）的东西不受这条限制。`,
      `说方位用 {dir:'front-left', distance:2.4} 这类意图（可用 front / front-left / left / front-right / right，两两组合的正前方写法也认），不要自己把方向词换算成坐标数字。`,
    ].join('\n');
  }
  return [
    'Direction cheat-sheet (measured in the frame, not in world axes):',
    '"In front / facing" = centre of the frame, deeper = smaller z. "On the left" = left half of the frame (smaller world x is just an approximation of it); "on the right" = right half. Never read "on the left" as world -X — that is directly beside the visitor, a 90° turn away.',
    '**The visitor cannot turn around**: the gaze is locked forward and only 0.65 m of back wall sits behind them, so "behind" is invisible and back / back-left / back-right are rejected by the solver. To mean "deeper into the room", increase the front distance (3.4~4.2 already touches the far wall).',
    'Anything standing on the floor can only go beyond z=-1.5 (3.4 m from the eye); closer than that it falls below the bottom edge. Desk-height things (y≈0.77) are exempt.',
    'Express directions as an intent like {dir:\'front-left\', distance:2.4} (front / front-left / left / front-right / right, plus the left-front style word orders) — never convert a direction word into raw coordinates yourself.',
  ].join('\n');
}

function anchors(zh: boolean): string {
  const body = ROBOT_BODY['robot-body'];
  const head = ROBOT_BODY['robot-head'];
  const visor = ROBOT_BODY['robot-visor'];
  const antenna = ROBOT_BODY['robot-antenna'];
  const size = (v: Triple) => v.join('×');
  if (zh) {
    return `P-9 身体锚点（给它穿戴用 attach，局部坐标以节点自身为原点，y 向上、+z 是它正面）：robot-body 躯干中心 (0,0,0)、尺寸 ${size(body.size)}，挂点在 (±${body.shoulder[0]},${body.shoulder[1]},0) 是两肩、${at(body.base)} 是底；robot-head 头中心 (0,0,0)、尺寸 ${size(head.size)}，头顶 ${at(head.top)}、脸朝 +z；robot-visor 面罩在头正面 z≈+${visor.faceZ}；robot-antenna 天线从头顶右侧 ${at(antenna.root)} 竖起。`;
  }
  return `P-9 body anchors (for dressing, use attach with LOCAL coords relative to the node; y up, +z is its front): robot-body torso center (0,0,0), size ${size(body.size)}, shoulders at (±${body.shoulder[0]},${body.shoulder[1]},0), base at ${at(body.base)}; robot-head center (0,0,0), size ${size(head.size)}, top of head ${at(head.top)}, face toward +z; robot-visor on the face at z≈+${visor.faceZ}; robot-antenna rises from the head-top right at ${at(antenna.root)}.`;
}

/** 穿戴提示：room_code 工具说明、P-9 规则层、房间地图共用 */
export function wearHint(locale: Locale): string {
  const zh = locale === 'zh';
  return zh
    ? `给 P-9 穿戴：改颜色/体型用 room.set('robot-body'/'robot-head',{...})；帽子围巾这类新形状必须用 room.add 造几何体并 attach 到身体节点（${WEAR.hat} 是红帽戴头上，${WEAR.scarf} 是红围巾挂脖子）。局部坐标很小（±0.3 内），身体锚点见房间地图；别用房间的大坐标穿戴，否则帽子飘屋子中间、围巾挂到胸前。挂上去会跟着它转向和摇摆，不用你算世界坐标。`
    : `To dress P-9: change colour or size with room.set('robot-body'/'robot-head',{...}); hats and scarves must be new geometry via room.add with attach (${WEAR.hat} is a red hat on the head, ${WEAR.scarf} is a red scarf at the neck). Local coords are small (within ±0.3), see the room map for body anchors — never use the big room coordinates, or the hat floats in the middle of the room. Attached pieces follow its turns and sway; no need to compute world positions.`;
}


/**
 * 此刻每个面上还能放多大——模型看不到画面，这是它判断「放不放得下」的唯一依据。
 *
 * 以前只给载体名义尺寸（桌面 1.75×0.72），但桌面上立着显示器、床上堆着被子，
 * 名义尺寸根本不能用；模型写完代码才发现放不下，只能靠报错重试一轮。
 * 现在按真实占用现算一遍最大可放方形，并按大小降序排——第一眼看的就是最能放的地方。
 */
function spaceText(zh: boolean): string {
  const rows = carriers()
    .filter((part) => part.id !== 'ceiling' && part.id !== 'floor')
    .map((part) => ({ id: part.id, zh: part.zh, kind: part.kind, face: part.face, side: maxSquareOn(part.id) }));
  // 支撑面能「站/坐/搁」东西，挂面只能贴上去——混在一行会让模型以为墙上能摆花瓶
  const isStand = (r: { kind: string; face?: string }) => r.kind === 'support' && r.face === '+y';
  const stand = rows.filter(isStand).sort((a, b) => b.side - a.side || a.id.localeCompare(b.id));
  const hang = rows.filter((r) => !isStand(r)).sort((a, b) => b.side - a.side || a.id.localeCompare(b.id));
  const fmt = (r: { id: string; side: number }) => (r.side > 0 ? `${r.id} ${r.side.toFixed(2)}` : `${r.id}✗`);

  // 地面必须按画面列分开给：总的 "floor 2.95" 会让人以为正前方也能放 2.95，
  // 实际正前方站着书桌、只剩几十厘米——「说了正前方、东西却挤到边上」就是这么来的。
  const columns: Array<{ zh: string; en: string; range: [number, number] }> = [
    { zh: '最左', en: 'far-left', range: [-1, -0.55] },
    { zh: '左中', en: 'left-mid', range: [-0.55, -0.18] },
    { zh: '正中', en: 'centre', range: [-0.18, 0.18] },
    { zh: '右中', en: 'right-mid', range: [0.18, 0.55] },
    { zh: '最右', en: 'far-right', range: [0.55, 1] },
  ];
  const floorLine = columns
    .map((c) => {
      // visibleOnly：地面只算「玩家真看得见」的那条带，脚边看不见的不算
      const side = maxSquareOn('floor', { uRange: c.range, visibleOnly: true });
      return `${zh ? c.zh : c.en} ${side > 0 ? side.toFixed(2) : '✗'}`;
    })
    .join('  ');
  const widest = columns
    .map((c) => ({ ...c, side: maxSquareOn('floor', { uRange: c.range, visibleOnly: true }) }))
    .sort((a, b) => b.side - a.side)[0];
  const biggest = stand.find((r) => r.side >= 0.6);

  return zh
    ? `此刻的空余空间（单位米；每个数＝这个面现在能放下的最大方形边长，✗＝连 0.15 的物件都塞不进；已按大小降序）：\n`
      + `支撑面（能站/搁东西）：${stand.map(fmt).join('  ')}\n`
      + `地面按画面列（左→右）：${floorLine}\n`
      + `挂面（能贴东西）：${hang.map(fmt).join('  ')}\n`
      + '**写 room.add 之前先查这三行**：物件的宽和深都必须 ≤ 对应位置的数，超了必然报错、玩家这一轮就白等。'
      + '别看载体名义尺寸（那是空着才成立），这里才是扣掉家具杂物之后的真实剩余。'
      + `地面最宽的是「${widest.zh}」${widest.side > 0 ? widest.side.toFixed(2) : '✗'}——玩家要放的东西比它大，就得换成同侧的支撑面。`
      + (biggest ? `画面左边地面站不住东西，但 ${biggest.id}（${zh ? biggest.zh : biggest.id}）有 ${biggest.side.toFixed(2)} 米见方、和桌面一样高，「左手边放东西」优先用它。` : '')
    : `Free space right now (metres; each number = the largest square that fits there today, ✗ = not even a 0.15 object; largest first):\n`
      + `Support surfaces (things stand/sit on them): ${stand.map(fmt).join('  ')}\n`
      + `Floor by frame column (left→right): ${floorLine}\n`
      + `Hanging surfaces (things stick to them): ${hang.map(fmt).join('  ')}\n`
      + '**Check these three lines before room.add**: the object\'s width and depth must both be ≤ the number at that spot, or it fails and the visitor waits a turn for nothing. '
      + 'Do not trust nominal carrier sizes — these are the real remainders after furniture and clutter. '
      + `Widest floor column: ${widest.en} ${widest.side > 0 ? widest.side.toFixed(2) : '✗'} — anything bigger must go on a same-side support surface.`;
}

/** 完整房间地图，进 roomContextBlock */
export function roomMapText(locale: Locale): string {
  const zh = locale === 'zh';
  return [
    viewText(locale),
    spaceText(zh),
    zh
      ? `屋子 ${bounds()}；玩家视点固定在 ${at(ROOM_EYE)}，默认朝 -Z。`
      : `Room ${bounds()}; the visitor's eye is fixed at ${at(ROOM_EYE)}, facing -Z.`,
    zh
      ? `四面墙的 id：玩家正对着的那面（有窗、日历、书桌、门）是 ${WALLS.facing.id}（${WALLS.facing.axis}），${WALLS.behind.id}（${WALLS.behind.axis}）在玩家身后，${WALLS.left.id} 和 ${WALLS.right.id} 是左右两侧（x 分别是 ${WALLS.left.axis} 和 ${WALLS.right.axis}）。挂东西用 {on:'墙id'}，左右仍按画面理解。头顶是 y≈${OVERHEAD_Y}。`
      : `Wall ids: the wall the visitor faces (window, calendar, desk, door) is ${WALLS.facing.id} (${WALLS.facing.axis}); ${WALLS.behind.id} (${WALLS.behind.axis}) is behind them; ${WALLS.left.id} and ${WALLS.right.id} are the two sides (x ${WALLS.left.axis} and ${WALLS.right.axis}). Hang things with {on:'wall-id'} — left and right are still read from the frame. Overhead = y near ${OVERHEAD_Y}.`,
    zh
      ? `注意：id 里的 back/front 是坐标命名，和玩家的感受相反——${WALLS.facing.id} 是玩家面前的墙，${WALLS.behind.id} 才是玩家身后的墙。玩家说「身后的墙」一律指 ${WALLS.behind.id}，不是 ${WALLS.facing.id}，更不是右边的 ${WALLS.right.body}。`
      : `Careful: the id suffix back/front follows coordinates, NOT the visitor's feelings — ${WALLS.facing.id} is the wall the visitor faces, ${WALLS.behind.id} is the wall behind them. When the visitor says "the wall behind me", that always means ${WALLS.behind.id}, never ${WALLS.facing.id} and never the right-side ${WALLS.right.body} wall.`,
    zones(zh),
    furnitureBearingText(locale),
    carrierIndexText(locale),
    anchors(zh),
    wearHint(locale),
  ].join('\n');
}

/** 简短坐标提示：进 room_code 工具说明与 P-9 规则层 */
export function coordHint(locale: Locale): string {
  const zh = locale === 'zh';
  return zh
    ? `房间 ${bounds()}，天花板 y=${ROOM_BOUNDS.y[1]}；玩家视点 ${at(ROOM_EYE)}、视线水平。方位一律按画面算：「面前」= 画面中央，「左手边」= 画面左半边（不是世界 -X，那在正侧面），「右手边」= 画面右半边。玩家不能转身——「身后」只有 0.65 米后墙，什么都看不见，back 系方位求解器直接报错，要「更里面」就把 front 的 distance 调大。站在地上的东西只能放 z<-1.5（离眼 3.4 米以外），再往前就掉出画面下缘；桌面高度 y≈0.77 的不受这条限制。放东西用 on/in/above/dir 四种意图，坐标交给求解器。id 里的 back/front 是坐标命名，和玩家感受相反：${WALLS.facing.id} 是面前的墙，${WALLS.behind.id} 才是身后的墙。`
    : `Room ${bounds()}, ceiling y=${ROOM_BOUNDS.y[1]}; the visitor's eye ${at(ROOM_EYE)}, level gaze. Directions are measured in the frame: "in front" = centre of the frame, "on the left" = left half of the frame (NOT world -X, which is directly beside them), "on the right" = right half. The visitor cannot turn around — "behind" is just 0.65 m of back wall and always invisible, so back-style directions are rejected by the solver; for "deeper in" increase the front distance. Anything on the floor can only go beyond z=-1.5 (3.4 m from the eye) or it falls below the bottom edge; desk-height y≈0.77 is exempt. Place things with on/in/above/dir — the solver computes coordinates. The back/front in ids follow coordinates, not feelings: ${WALLS.facing.id} is the wall they face, ${WALLS.behind.id} is the one behind them.`;
}
