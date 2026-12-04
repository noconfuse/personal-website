/**
 * 方位换算回归。
 * 两条铁律：
 *  1. 可用的 dir 必须落在画面里、不穿墙、左右不越界；
 *  2. back 系（视角固定朝前，玩家不能转身）必须硬拒绝，并给出可用替代。
 */
import { solvePlacement, footprintOf, PlacementError } from '/Users/paul/workspace/personal-website/lib/placement-solver.ts';
import { DIRECTIONS, ROOM_BOUNDS } from '/Users/paul/workspace/personal-website/lib/scene-manifest.ts';

let pass = 0;
const fails: string[] = [];
const ok = (name: string, cond: boolean, extra = '') => {
  if (cond) pass += 1;
  else fails.push(`${name}${extra ? ` → ${extra}` : ''}`);
};

const shapes = [
  { label: '小箱 0.3', fp: footprintOf({ kind: 'box', width: 0.3, height: 0.3, depth: 0.3 }) },
  { label: '树 1.6', fp: footprintOf({ kind: 'cone', radiusBottom: 0.5, height: 1.6 }) },
  { label: '矮凳 0.45', fp: footprintOf({ kind: 'cylinder', radiusBottom: 0.2, height: 0.45 }) },
];

for (const dir of Object.keys(DIRECTIONS)) {
  const behind = Boolean(DIRECTIONS[dir].behind);
  for (const shape of shapes) {
    if (behind) {
      // 身后那 0.65 米是后墙本身；放行就等于「说了但房间里没有」
      let threw = false;
      let msg = '';
      try {
        solvePlacement({ dir, distance: 1.2 }, shape.fp, [], 'bottom');
      } catch (error) {
        threw = error instanceof PlacementError;
        msg = error instanceof Error ? error.message : String(error);
      }
      ok(`${dir}/${shape.label} 必须拒绝`, threw, msg.slice(0, 50));
      ok(`${dir}/${shape.label} 报错给替代`, /front|left|right/.test(msg), msg.slice(0, 50));
      continue;
    }
    let result;
    try {
      result = solvePlacement({ dir, distance: 1.2 }, shape.fp, [], 'bottom');
    } catch (error) {
      // 左侧几列被杂物堆占死时，报错是合法结论——但必须说清最近能放哪儿，
      // 不能只是失败；也绝不能变成「悄悄挪到画面正中」。
      const msg = error instanceof Error ? error.message : String(error);
      ok(`${dir}/${shape.label} 报错要给最近位置`, /最近还能放下/.test(msg), msg.slice(0, 50));
      continue;
    }
    const [x, y, z] = result.position;
    const inside = Math.abs(x) <= ROOM_BOUNDS.x[1] && z >= ROOM_BOUNDS.z[0] && z <= ROOM_BOUNDS.z[1];
    ok(`${dir}/${shape.label} 不穿墙`, inside, `(${x},${y},${z})`);
    ok(`${dir}/${shape.label} 在画面里`, result.onScreen, `(${x},${y},${z}) sx=${result.screen.x} sy=${result.screen.y}`);
    ok(`${dir}/${shape.label} 左右不越界`, Math.abs(result.screen.x) <= 1, `sx=${result.screen.x}`);
    // 说左边就得在左边，不能被外扩推回正中
    const wantSide = DIRECTIONS[dir].sx;
    if (Math.abs(wantSide) >= 0.5) {
      ok(`${dir}/${shape.label} 留在指定那一侧`,
        Math.sign(result.screen.x) === Math.sign(wantSide) && Math.abs(result.screen.x) >= Math.abs(wantSide) * 0.3,
        `sx=${result.screen.x}`);
    }
  }
}

// 地面方位词里的 back 同样要拒
{
  let threw = false;
  let msg = '';
  try {
    solvePlacement({ on: 'floor', at: 'back' }, footprintOf({ kind: 'box', width: 0.4, height: 0.4, depth: 0.4 }), [], 'bottom');
  } catch (error) {
    threw = error instanceof PlacementError;
    msg = error instanceof Error ? error.message : String(error);
  }
  ok('floor at back 必须拒绝', threw, msg.slice(0, 50));
}

// 玩家说「地上左边」：那块地被杂物堆占死，必须报错，且报错要给出最近能放哪儿
{
  let msg = '';
  try {
    solvePlacement({ on: 'floor', at: 'left' }, footprintOf({ kind: 'box', width: 0.4, height: 0.4, depth: 0.4 }), [], 'bottom');
  } catch (error) {
    msg = error instanceof Error ? error.message : String(error);
  }
  ok('floor at left 报错', /放不下/.test(msg), msg.slice(0, 40));
  ok('floor at left 报错给最近位置', /最近还能放下/.test(msg), msg.slice(0, 40));
}
{
  const r = solvePlacement({ on: 'floor', at: 'right' }, footprintOf({ kind: 'box', width: 0.4, height: 0.4, depth: 0.4 }), [], 'bottom');
  ok('floor at right 仍在画面右半边', r.onScreen && r.screen.x > 0, `x=${r.position[0]} sx=${r.screen.x}`);
}
{
  const r = solvePlacement({ on: 'floor', at: 'center' }, footprintOf({ kind: 'box', width: 0.4, height: 0.4, depth: 0.4 }), [], 'bottom');
  ok('floor at center 在画面中间', r.onScreen && Math.abs(r.screen.x) < 0.2, `sx=${r.screen.x}`);
}
{
  // front 要真的比 center 更靠屋里，否则这两个词对模型没有任何区分度
  const c = solvePlacement({ on: 'floor', at: 'center' }, footprintOf({ kind: 'box', width: 0.4, height: 0.4, depth: 0.4 }), [], 'bottom');
  const f = solvePlacement({ on: 'floor', at: 'front' }, footprintOf({ kind: 'box', width: 0.4, height: 0.4, depth: 0.4 }), [], 'bottom');
  ok('floor at front 在画面里', f.onScreen, `sx=${f.screen.x}`);
  ok('front 比 center 更靠里', f.position[2] < c.position[2] - 0.3, `front z=${f.position[2]} center z=${c.position[2]}`);
}
// 桌面这类载体仍然贴面不挪位
{
  const r = solvePlacement({ on: 'desk.top', at: 'left' }, footprintOf({ kind: 'sphere', radius: 0.08 }), [], 'center');
  ok('desk.top 左仍然贴桌面左', r.position[0] < -0.3 && Math.abs(r.position[1] - 0.85) < 0.02, `(${r.position})`);
}
// 矮东西默认距离被自动拉远
{
  const r = solvePlacement({ dir: 'front' }, footprintOf({ kind: 'box', width: 0.3, height: 0.3, depth: 0.3 }), [], 'bottom');
  ok('矮东西自动拉远', r.pushedBack, `z=${r.position[2]} pushedBack=${r.pushedBack}`);
}

console.log(`dir-screen: ${pass}/${pass + fails.length}`);
if (fails.length) {
  for (const f of fails) console.log('  失败 →', f);
  process.exitCode = 1;
}
