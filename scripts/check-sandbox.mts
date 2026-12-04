/**
 * 「装饰房间」静默失败的回归。
 *
 * 两个真 bug：
 * 1. assertSceneCode 的禁用词正则连字符串/注释一起扫，
 *    room.set('lamp-window',...) 里的 window 被当成浏览器 API，整段代码被拒。
 *    三轮重试全被拒后前端只显示「走神了」，玩家完全看不出原因。
 * 2. 模型把海报宽高当像素写（512×640），引擎按米收下，求解器判「放不下」，
 *    同样导致整段补丁失败。
 */
import assert from 'node:assert/strict';
import { assertSceneCode } from '../components/room/scene-descriptors';
import { executeScenePatch } from '../components/room/scene-engine';

let pass = 0;
const total: string[] = [];
function ok(label: string, cond: boolean, detail = ''): void {
  total.push(label);
  if (cond) pass += 1;
  else console.error(`✗ ${label}${detail ? ` — ${detail}` : ''}`);
}

/* 1. 禁用词只查代码本身，不查字符串和注释 */
const cases: [string, string, boolean][] = [
  ['id 里带 window', "room.set('lamp-window',{color:'#4fa8c8'});", true],
  ['注释里带 document', "// document 不能碰\nroom.mood('warm');", true],
  ['字符串里带 fetch', "room.text3d('fetch me a coffee');", true],
  ['模板字面含 window 词', 'room.text3d(`the window is open`);', true],
  ['真的调 window', "window.location='x';", false],
  ['真的调 fetch', "fetch('http://x');", false],
  ['真的用 eval', "eval('1+1');", false],
  ['模板插值里调 fetch', 'room.text3d(`${fetch("http://x")}`);', false],
];
for (const [label, code, shouldPass] of cases) {
  let allowed = true;
  let msg = '';
  try { assertSceneCode(code); } catch (e) { allowed = false; msg = e instanceof Error ? e.message : String(e); }
  ok(`沙箱：${label}`, allowed === shouldPass, `${allowed ? '放行' : `拦下 ${msg}`}，期望 ${shouldPass ? '放行' : '拦下'}`);
}

/* 2. 海报尺寸：像素按 1000px=1m 折算，米数原样保留 */
{
  const r = executeScenePatch(
    "room.add(room.poster({title:'note',width:512,height:640}),{id:'p1',on:'wall-right'});",
    null,
  );
  const p = r.objects.find((o) => o.id === 'p1');
  ok('海报 512px 折成 0.51m', p?.width === 0.51, `width=${p?.width}`);
  ok('海报 640px 折成 0.64m', p?.height === 0.64, `height=${p?.height}`);
}
{
  const r = executeScenePatch(
    "room.add(room.poster({title:'note',width:0.6,height:0.8}),{id:'p2',on:'wall-back'});",
    null,
  );
  const p = r.objects.find((o) => o.id === 'p2');
  ok('海报米数不被改写', p?.width === 0.6 && p?.height === 0.8, `${p?.width}×${p?.height}`);
}

/* 3. 线上抓到的真实「装饰房间」代码：必须整段通过，而不是静默失败 */
const realDeco = `room.mood('warm');
room.set('lamp-ceiling',{color:'#ffb46b',intensity:1.2,beam:'glow',shape:'globe',material:'frosted'});
room.set('lamp-window',{color:'#4f8f9e',intensity:0.7});
room.set('robot-core',{color:'#ffcc66'});
room.add(room.particles({count:40,color:'#ffd18a',particleSize:0.02,spread:2.2,speed:0.12,particleKind:'firefly'}),{id:'room-firefly',dir:'front',distance:2.6,height:'eye'});
room.add(room.poster({title:'第七区 3088',body:'海平面 +61 米\\n水位还在涨',footer:'—— 主人鹿码人',style:'note',bg:'#e8dcc0',fg:'#3a2f22',width:0.6,height:0.8}),{id:'room-note',on:'wall-back',at:'right'});
room.add(room.sphere({radius:0.07,color:'#ffd9a0',material:'neon',emissive:2}),{id:'glow-l',on:'scrap.top',at:'left'});
room.add(room.sphere({radius:0.07,color:'#ffd9a0',material:'neon',emissive:2}),{id:'glow-r',on:'scrap.top',at:'right'});
room.animate('glow-l',{type:'pulse',amplitude:0.25,speed:0.6});
room.animate('glow-r',{type:'pulse',amplitude:0.25,speed:0.45});
room.animate('room-firefly',{type:'float',amplitude:0.15,speed:0.3});`;
{
  let passed = true;
  let msg = '';
  try {
    assertSceneCode(realDeco);
    const r = executeScenePatch(realDeco, null);
    // set/animate 改的是已有节点，不生成新物件；真正新增的是粒子、海报、两颗光球
    const ids = new Set(r.objects.map((o) => o.id));
    passed = ['room-firefly', 'room-note', 'glow-l', 'glow-r'].every((id) => ids.has(id));
    msg = `${r.objects.length} 件：${[...ids].join(', ')}`;
  } catch (e) {
    passed = false;
    msg = e instanceof Error ? e.message : String(e);
  }
  ok('真实装饰代码整段可执行', passed, msg);
}

assert.equal(pass, total.length, `${pass}/${total.length}`);
console.log(`✓ ${pass}/${total.length}`);
