/**
 * 一致性回归：地图里报的「空余尺寸」必须和求解器的真实行为对得上。
 * 报了 N 就一定放得下 ≤N 的东西，报了 ✗ 就一定放不下 —— 否则等于换一种方式骗模型。
 */
import { solvePlacement, footprintOf, maxSquareOn } from '../lib/placement-solver';

let pass = 0;
const fails: string[] = [];
const ok = (name: string, cond: boolean, extra = '') => {
  if (cond) pass += 1;
  else fails.push(`${name}${extra ? ` → ${extra}` : ''}`);
};

const columns: Array<{ zh: string; range: [number, number]; intent: string }> = [
  { zh: '最左', range: [-1, -0.55], intent: 'left' },
  { zh: '左中', range: [-0.55, -0.18], intent: 'front-left' },
  { zh: '正中', range: [-0.18, 0.18], intent: 'front' },
  { zh: '右中', range: [0.18, 0.55], intent: 'front-right' },
  { zh: '最右', range: [0.55, 1], intent: 'right' },
];

// 1 地面每一列：地图数值 vs 实际能不能放
for (const col of columns) {
  const reported = maxSquareOn('floor', { uRange: col.range, visibleOnly: true });
  // 报多少，就用略小于它的尺寸试；必须成功
  if (reported >= 0.2) {
    const size = Math.max(0.15, reported - 0.05);
    try {
      const r = solvePlacement(
        { dir: col.intent, distance: 3.4 } as never,
        footprintOf({ kind: 'box', width: size, height: size, depth: size }),
        [],
        'bottom',
      );
      ok(`${col.zh} 报 ${reported.toFixed(2)} 时 ${size.toFixed(2)} 放得下`, r.onScreen, `sx=${r.screen.x.toFixed(2)}`);
      // 而且要落在这一列附近（不能报「最左」结果跑到右边）
      const [lo, hi] = col.range;
      const slack = 0.25;
      ok(`${col.zh} 落点仍在这一列`, r.screen.x >= lo - slack && r.screen.x <= hi + slack, `sx=${r.screen.x.toFixed(2)}`);
    } catch (error) {
      fails.push(`${col.zh} 报 ${reported.toFixed(2)}，但 ${size.toFixed(2)} 放不下：${String(error).slice(0, 50)}`);
    }
  } else {
    // 报 ✗ 或接近 0：放一个 0.2 的必须失败
    let threw = false;
    try {
      solvePlacement(
        { dir: col.intent, distance: 3.4 } as never,
        footprintOf({ kind: 'box', width: 0.2, height: 0.2, depth: 0.2 }),
        [],
        'bottom',
      );
    } catch {
      threw = true;
    }
    ok(`${col.zh} 报✗时 0.2 也放不下`, threw, `reported=${reported}`);
  }
}

// 2 支撑面：报多少就放得下多少
const carriers: Array<{ id: string; intent: Record<string, unknown> }> = [
  { id: 'scrap.top', intent: { on: 'scrap.top' } },
  { id: 'desk.top', intent: { on: 'desk.top' } },
  { id: 'tv.top', intent: { on: 'tv.top' } },
  { id: 'bed.mattress', intent: { on: 'bed.mattress' } },
  { id: 'crate.top', intent: { on: 'crate.top' } },
];
for (const c of carriers) {
  const reported = maxSquareOn(c.id);
  if (reported <= 0) continue;
  const size = Math.max(0.15, reported - 0.05);
  try {
    solvePlacement(
      c.intent as never,
      footprintOf({ kind: 'box', width: size, height: size, depth: size }),
      [],
      'center',
    );
    ok(`${c.id} 报 ${reported.toFixed(2)} 时 ${size.toFixed(2)} 放得下`, true);
  } catch (error) {
    fails.push(`${c.id} 报 ${reported.toFixed(2)}，但 ${size.toFixed(2)} 放不下：${String(error).slice(0, 50)}`);
  }
}

console.log(`space-consistency: ${pass}/${pass + fails.length}`);
if (fails.length) {
  for (const f of fails) console.log('  失败 →', f);
  process.exitCode = 1;
}
