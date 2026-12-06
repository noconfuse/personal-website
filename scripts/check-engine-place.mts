/**
 * 引擎侧回归：意图 + position 同时出现时，position 是相对落点的偏移，
 * 同一组意图的零件共用同一个基准点——这决定了一棵用七个零件拼的树会不会塌成一个点。
 */
import { executeScenePatch } from '../components/room/scene-engine';

let pass = 0;
const fails: string[] = [];
const ok = (name: string, cond: boolean, extra = '') => {
  if (cond) pass += 1;
  else fails.push(`${name}${extra ? ` → ${extra}` : ''}`);
};
const run = (code: string) => executeScenePatch(code, null);
const at = (r: ReturnType<typeof run>, id: string) => r.objects.find((o) => o.id === id);

// 1 意图 + position：position 当偏移，不是绝对坐标
// 用 front-right：画面正中那块地站着书桌，1 米见方的树在正前方确实放不下
{
  const r = run(`
    room.add(room.cylinder({height:0.35}), {id:'trunk', dir:'front-right', distance:2.6});
    room.add(room.cone({radiusBottom:0.55,height:1.15}), {id:'body', dir:'front-right', distance:2.6, position:[0,0.85,0]});
  `);
  const trunk = at(r, 'trunk')!;
  const body = at(r, 'body')!;
  ok('树干落在地面', Math.abs(trunk.position[1] - 0.175) < 0.01, `y=${trunk.position[1]}`);
  ok('树身叠在树干正上方', Math.abs(body.position[1] - 0.85) < 0.01, `y=${body.position[1]}`);
  ok('树身和树干同一水平位置', Math.abs(body.position[0] - trunk.position[0]) < 0.02 && Math.abs(body.position[2] - trunk.position[2]) < 0.02);
  ok('树身没被当成独立障碍挪走', !body.moved);
}
// 2 多个零件的横向偏移各自生效
{
  const r = run(`
    room.add(room.cone({radiusBottom:0.4,height:1.2}), {id:'t', dir:'front-right', distance:2.6});
    room.add(room.sphere({radius:0.05}), {id:'l1', dir:'front-right', distance:2.6, position:[0.3,0.7,0]});
    room.add(room.sphere({radius:0.05}), {id:'l2', dir:'front-right', distance:2.6, position:[-0.3,0.9,0]});
  `);
  const t = at(r, 't')!;
  const l1 = at(r, 'l1')!;
  const l2 = at(r, 'l2')!;
  ok('彩灯左右分开', Math.abs((l1.position[0] - t.position[0]) - 0.3) < 0.01 && Math.abs((l2.position[0] - t.position[0]) + 0.3) < 0.01, `${l1.position[0]} / ${l2.position[0]}`);
  ok('彩灯高度分开', Math.abs(l1.position[1] - 0.7) < 0.01 && Math.abs(l2.position[1] - 0.9) < 0.01);
}
// 3 placement 参数里的 id 要生效（否则 animate 找不到）
{
  const r = run(`
    room.add(room.crystal({radius:0.1}), {id:'star', dir:'front', distance:2.6});
    room.animate('star', {type:'pulse', amplitude:0.2});
  `);
  ok('placement.id 生效', Boolean(at(r, 'star')), r.objects.map((o) => o.id).join(','));
  ok('动画挂到了这个 id', r.animations.some((a) => a.id === 'star'));
}
// 4 两个独立物件都写 dir、都没有偏移：必须互相避让，不能叠在一起
{
  const r = run(`
    room.add(room.box({width:0.3,height:0.3,depth:0.3}), {id:'b1', dir:'front', distance:2.6});
    room.add(room.box({width:0.3,height:0.3,depth:0.3}), {id:'b2', dir:'front', distance:2.6});
  `);
  const a = at(r, 'b1')!;
  const b = at(r, 'b2')!;
  ok('两个箱子不重叠', Math.hypot(a.position[0] - b.position[0], a.position[2] - b.position[2]) > 0.25, `${a.position} vs ${b.position}`);
}
// 5 只给 intent 不给 offset，仍然落在画面里
{
  const r = run(`room.add(room.cone({radiusBottom:0.5,height:1.6}), {id:'tree', dir:'front-right', distance:2.4})`);
  const tree = at(r, 'tree')!;
  ok('dir:front-right 落在画面里', Math.abs(tree.position[0]) < 2.2 && tree.position[2] < 0, `${tree.position}`);
}
// 6 dir:left 那片地被杂物堆占死，必须报错而不是偷偷挪到正中
{
  let msg = '';
  try {
    run(`room.add(room.cone({radiusBottom:0.5,height:1.6}), {id:'tree', dir:'left', distance:2.4})`);
  } catch (error) {
    msg = error instanceof Error ? error.message : String(error);
  }
  ok('dir:left 因杂物堆报错', /放不下|占着/.test(msg), msg.slice(0, 40));
  ok('报错指出最近可放位置', /最近还能放下/.test(msg), msg.slice(0, 40));
}

// 7 氛围效果不占位、不需要落点意图——雪尘/灯光不该把整段补丁打回重写
{
  const r = run(`
    room.add(room.particles({count:30, id:'snow'}));
    room.add(room.light({intensity:1, id:'lamp'}));
    room.add(room.spot({color:'#ffffff', id:'beam'}));
  `);
  ok('粒子免落点', r.objects.some((o) => o.id === 'snow' && o.kind === 'particles'), r.objects.map((o) => o.id).join(','));
  ok('灯免落点', r.objects.some((o) => o.id === 'lamp' && o.kind === 'light'));
  ok('聚光灯免落点', r.objects.some((o) => o.id === 'beam' && o.kind === 'spot'));
  ok('效果有房间级默认位置', r.objects.every((o) => Array.isArray(o.position) && o.position.length === 3));
}
// 8 只给 id、不给意图的小细节也要生效
{
  const r = run(`room.add(room.particles({count:20}), {id:'snow-only-id'})`);
  ok('只给 id 的粒子能加进去', r.objects.some((o) => o.id === 'snow-only-id'));
}
// 9 氛围效果不挡后面的实体：先放一大片粒子，树照样能落在同一方位
{
  const r = run(`
    room.add(room.particles({count:60, spread:3, id:'snow-wide'}));
    room.add(room.cone({radiusBottom:0.4, height:1.2}), {id:'tree2', dir:'front-right', distance:2.6});
  `);
  ok('粒子不挡实体落点', r.objects.some((o) => o.id === 'tree2'), r.objects.map((o) => o.id).join(','));
}
// 10 实体仍然必须说放哪，别把豁免扩大化
{
  let msg = '';
  try { run(`room.add(room.cone({radiusBottom:0.5, height:1.2}))`); }
  catch (error) { msg = error instanceof Error ? error.message : String(error); }
  ok('实体没落点仍报错', /没说放哪/.test(msg), msg.slice(0, 40));
}

// 11 near：相对家具落点——床在画面左外，near bed 要落画面左侧，不能跑正中
{
  const r = run(`
    room.add(room.cone({radiusBottom:0.4, height:1.2}), {id:'bed-tree', near:'bed', side:'front'});
  `);
  const tree = r.objects.find((o) => o.id === 'bed-tree');
  ok('near bed 落点存在', Boolean(tree));
  ok('near bed 落在画面左侧', Boolean(tree && tree.position[0] < -0.8), tree ? `x=${tree.position[0]}` : '');
  ok('near bed 不落正中', Boolean(tree && Math.abs(tree.position[0]) > 0.6));
}
// 12 near：右侧家具落画面右；near 组共用一根轴
{
  const r = run(`
    const g = room.group({id:'tv-g', near:'tv', side:'front', size:0.9});
    room.add(room.sphere({radius:0.2}), {group:'tv-g', offset:[0,0.5,0]});
    room.add(room.sphere({radius:0.1}), {id:'tv-star', near:'tv', side:'front', height:'eye'});
  `);
  const g = r.objects.find((o) => o.id === 'tv-g');
  const star = r.objects.find((o) => o.id === 'tv-star');
  ok('near tv 落在画面右侧', Boolean(g && g.position[0] > 0.5), g ? `x=${g.position[0]}` : '');
  ok('near 零件共用水平轴', Boolean(g && star && Math.abs(g.position[0] - star.position[0]) < 0.01 && Math.abs(g.position[2] - star.position[2]) < 0.01));
}
// 13 near 背后被拒（视角固定朝前）
{
  let msg = '';
  try { run(`room.add(room.cone({radiusBottom:0.4, height:1.2}), {near:'bed', side:'back'})`); }
  catch (error) { msg = error instanceof Error ? error.message : String(error); }
  ok('near back 被拒', /背后|画面外/.test(msg), msg.slice(0, 40));
}

console.log(`engine-place: ${pass}/${pass + fails.length}`);
if (fails.length) {
  for (const f of fails) console.log('  失败 →', f);
  process.exitCode = 1;
}
