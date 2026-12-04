/**
 * 房间空间参照的唯一真值源：边界、视点、方位、固定物、P-9 身体锚点。
 *
 * 房间地图、room_code 工具说明、P-9 规则层都从这里生成，
 * 不再把同一份坐标和穿戴例子手写三遍。这里只有纯数据 + 纯函数，
 * 客户端状态层和服务端提示词层都能安全引入。
 */
import type { Locale } from '@/config/site';

export type Triple = [number, number, number];
const at = (v: Triple): string => `(${v.join(',')})`;

/** 房间边界与玩家视点（固定不动） */
export const ROOM_BOUNDS = { x: [-3.2, 3.2], y: [0, 2.55], z: [-2.6, 2.6] } as const;
export const ROOM_EYE: Triple = [0, 1.5, 1.9];
export const OVERHEAD_Y = 2.4;

/** 玩家视角对应的墙 id。注意 id 的 back/front 是坐标命名，与玩家感受相反。 */
export const WALLS = {
  facing: { id: 'wall-back', axis: 'z=-2.6' },
  behind: { id: 'wall-front', axis: 'z=+2.6' },
  left: { id: 'wall-left', axis: 'x=-3.2' },
  right: { id: 'wall-right', axis: 'x=+3.2', body: 'x=2.6' },
} as const;

/** 固定物坐标：窗、日历、告示、门在面前墙；其余按列表位置 */
export const LANDMARKS: Record<string, Triple | number | number[]> = {
  windowX: -2.05,
  calendarX: -0.78,
  noticeX: [1.2, 1.9],
  doorX: 2.15,
  desk: [0, 0.74, -2.2],
  monitor: [0, 1.07, -2.05],
  p9: [-1.95, 0, -1.85],
  bed: [-2.05, 0, 1.7],
  radio: [-2.78, 0, -1.5],
  lamp: [0.05, 2.01, 0.35],
};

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
  scarf: "room.torus({radius:0.2,tube:0.05,color:'#c00',attach:'robot-body',position:[0,0.28,0]})",
} as const;

function bounds(): string {
  const x = ROOM_BOUNDS.x;
  const y = ROOM_BOUNDS.y;
  const z = ROOM_BOUNDS.z;
  return `x[${x[0]},${x[1]}] y[${y[0]},${y[1]}] z[${z[0]},${z[1]}]`;
}

function landmarks(zh: boolean): string {
  const L = LANDMARKS;
  const desk = L.desk as Triple;
  const monitor = L.monitor as Triple;
  const p9 = L.p9 as Triple;
  const bed = L.bed as Triple;
  const radio = L.radio as Triple;
  const lamp = L.lamp as Triple;
  const notices = L.noticeX as number[];
  if (zh) {
    return `固定物：面前墙 z≈-2.6 有窗 x=${L.windowX}、日历 x=${L.calendarX}、告示 x≈${notices[0]} 与 x≈${notices[1]}、封死的门 x≈${L.doorX}；书桌中心 ${at(desk)}，显示器 ${at(monitor)}；P-9 自己 ${at(p9)}；床 ${at(bed)} 在玩家左后方；收音机 ${at(radio)}；顶灯 ${at(lamp)}。`;
  }
  return `Fixed landmarks: front-facing wall z≈-2.6 has a window at x=${L.windowX}, a calendar at x=${L.calendarX}, notices at x≈${notices[0]} and x≈${notices[1]}, a sealed door at x≈${L.doorX}; desk center ${at(desk)}, monitor ${at(monitor)}; P-9 at ${at(p9)}; bed ${at(bed)} behind the visitor on the left; radio ${at(radio)}; ceiling bulb ${at(lamp)}.`;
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

/** 完整房间地图，进 roomContextBlock */
export function roomMapText(locale: Locale): string {
  const zh = locale === 'zh';
  return [
    zh
      ? `屋子 ${bounds()}；玩家视点固定在 ${at(ROOM_EYE)}，默认朝 -Z。`
      : `Room ${bounds()}; the visitor's eye is fixed at ${at(ROOM_EYE)}, facing -Z.`,
    zh
      ? `以玩家的眼睛为准说方位：玩家「面前 / 正对着」的是 ${WALLS.facing.axis} 那面墙（${WALLS.facing.id}，有窗、日历、书桌、门）；玩家「身后 / 背后」的是 ${WALLS.behind.axis} 那面墙（${WALLS.behind.id}），画面里看不见；「左手边」是 ${WALLS.left.axis}（${WALLS.left.id}），「右手边」是 ${WALLS.right.axis}（${WALLS.right.id}，墙体在 ${WALLS.right.body} 那侧）；头顶是 y≈${OVERHEAD_Y}。`
      : `Directions from the visitor's eyes: "in front / facing" = the wall at ${WALLS.facing.axis} (${WALLS.facing.id}, with window, calendar, desk, door); "behind" = the wall at ${WALLS.behind.axis} (${WALLS.behind.id}), out of view; "on the left" = ${WALLS.left.axis} (${WALLS.left.id}), "on the right" = ${WALLS.right.axis} (${WALLS.right.id}, the ${WALLS.right.body} side); overhead = y near ${OVERHEAD_Y}.`,
    zh
      ? `注意：id 里的 back/front 是坐标命名，和玩家的感受相反——${WALLS.facing.id} 是玩家面前的墙，${WALLS.behind.id} 才是玩家身后的墙。玩家说「身后的墙」一律指 ${WALLS.behind.id}，不是 ${WALLS.facing.id}，更不是右边的 ${WALLS.right.body}。`
      : `Careful: the id suffix back/front follows coordinates, NOT the visitor's feelings — ${WALLS.facing.id} is the wall the visitor faces, ${WALLS.behind.id} is the wall behind them. When the visitor says "the wall behind me", that always means ${WALLS.behind.id}, never ${WALLS.facing.id} and never the right-side ${WALLS.right.body} wall.`,
    landmarks(zh),
    anchors(zh),
    wearHint(locale),
  ].join('\n');
}

/** 简短坐标提示：进 room_code 工具说明与 P-9 规则层 */
export function coordHint(locale: Locale): string {
  const zh = locale === 'zh';
  return zh
    ? `坐标 ${bounds()}，天花板 y=${ROOM_BOUNDS.y[1]}；玩家视点 ${at(ROOM_EYE)} 朝 -Z，屏幕左=x 更小、往里=z 更小、头顶=y≈${OVERHEAD_Y}。按玩家视角：面前 = ${WALLS.facing.axis}（${WALLS.facing.id}，有窗和书桌），身后 = ${WALLS.behind.axis}（${WALLS.behind.id}，画面看不见），左手边 = ${WALLS.left.axis}（${WALLS.left.id}），右手边 = ${WALLS.right.axis}（${WALLS.right.id}）。id 里的 back/front 是坐标命名，和玩家感受相反；玩家说「身后的墙」就是 ${WALLS.behind.id}，别按字面猜。放东西前对照房间地图和固定家具位置。`
    : `Room ${bounds()}, ceiling y=${ROOM_BOUNDS.y[1]}; the visitor's eye ${at(ROOM_EYE)} faces -Z, screen-left = smaller x, deeper = smaller z, overhead = y≈${OVERHEAD_Y}. From the visitor's eyes: in front = ${WALLS.facing.axis} (${WALLS.facing.id}, window and desk), behind = ${WALLS.behind.axis} (${WALLS.behind.id}, out of view), on the left = ${WALLS.left.axis} (${WALLS.left.id}), on the right = ${WALLS.right.axis} (${WALLS.right.id}). The back/front in ids follow coordinates, not feelings; "the wall behind me" is always ${WALLS.behind.id}. Check the room map and fixed landmarks before placing anything.`;
}

/** 穿戴提示：room_code 工具说明、P-9 规则层、房间地图共用 */
export function wearHint(locale: Locale): string {
  const zh = locale === 'zh';
  return zh
    ? `给 P-9 穿戴：改颜色/体型用 room.set('robot-body'/'robot-head',{...})；帽子围巾这类新形状必须用 room.add 造几何体并 attach 到身体节点（${WEAR.hat} 是红帽戴头上，${WEAR.scarf} 是红围巾挂脖子）。局部坐标很小（±0.3 内），身体锚点见房间地图；别用房间的大坐标穿戴，否则帽子飘屋子中间、围巾挂到胸前。挂上去会跟着它转向和摇摆，不用你算世界坐标。`
    : `To dress P-9: change colour or size with room.set('robot-body'/'robot-head',{...}); hats and scarves must be new geometry via room.add with attach (${WEAR.hat} is a red hat on the head, ${WEAR.scarf} is a red scarf at the neck). Local coords are small (within ±0.3), see the room map for body anchors — never use the big room coordinates, or the hat floats in the middle of the room. Attached pieces follow its turns and sway; no need to compute world positions.`;
}
