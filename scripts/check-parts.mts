/**
 * 部件级寻址的引擎侧回归：room.set('desk.top') 这类点号 id 能不能被正确收下、
 * 拒绝不该有的属性、复位时只清自己。渲染层（材质是否真的换了）靠 CDP 截图验。
 */
import { executeScenePatch } from '../components/room/scene-engine';
import { SCENE_PARTS, normalizeNodeEdit, isScenePartId } from '../components/room/scene-descriptors';

let pass = 0;
const fails: string[] = [];
function ok(name: string, cond: boolean) {
  if (cond) pass += 1;
  else fails.push(name);
}

const run = (code: string) => executeScenePatch(code, null);
const nodeOf = (r: ReturnType<typeof run>, id: string) => r.nodes.find((n) => n.id === id);

// 1 部件改色被收下
{
  const r = run(`room.set('desk.top', { color: '#ff0000' })`);
  ok('set desk.top color', nodeOf(r, 'desk.top')?.color === '#ff0000');
  ok('set desk.top 不额外产生父节点', !nodeOf(r, 'desk'));
}
// 2 父节点照旧
{
  const r = run(`room.set('desk', { color: '#123456' })`);
  ok('set desk color', nodeOf(r, 'desk')?.color === '#123456');
}
// 3 父子同时存在，各存一条，互不覆盖
{
  const r = run(`
    room.set('desk', { color: '#123456' })
    room.set('desk.top', { color: '#ff0000' })
  `);
  ok('父子并存', nodeOf(r, 'desk')?.color === '#123456' && nodeOf(r, 'desk.top')?.color === '#ff0000');
  ok('两条记录', r.nodes.filter((n) => n.id === 'desk' || n.id === 'desk.top').length === 2);
}
// 4 部件不支持 scale，整条被拒并发错
{
  let thrown = '';
  try { run(`room.set('desk.top', { scale: 2 })`); } catch (error) { thrown = String(error); }
  ok('部件拒绝 scale', /合法属性/.test(thrown));
}
// 5 部件可以隐藏
{
  const r = run(`room.set('desk.legs', { visible: false })`);
  ok('部件 visible', nodeOf(r, 'desk.legs')?.visible === false);
}
// 6 reset 只清自己
{
  const r = run(`
    room.set('desk', { color: '#123456' })
    room.set('desk.top', { color: '#ff0000' })
    room.reset('desk.top')
  `);
  ok('reset 部件清掉自己', !nodeOf(r, 'desk.top'));
  ok('reset 部件不动父节点', nodeOf(r, 'desk')?.color === '#123456');
}
// 7 大小写归一
{
  const r = run(`room.set('DESK.TOP', { color: '#00ff00' })`);
  ok('大写归一', nodeOf(r, 'desk.top')?.color === '#00ff00');
}
// 8 不存在的部位报错，并提示用点号
{
  let thrown = '';
  try { run(`room.set('desk.nose', { color: '#00ff00' })`); } catch (error) { thrown = String(error); }
  ok('未知部位报错', /不支持的节点/.test(thrown) && /desk\.top/.test(thrown));
}
// 9 list() 里有部件，且带归属
{
  const r = run(`
    room.set('bed.pillow', { color: '#abcdef' })
    const list = room.list()
    if (!list.some((n) => n.kind === 'part' && n.body === 'bed')) throw new Error('list 缺部件')
    if (!list.some((n) => n.id === 'bed.pillow' && n.color === '#abcdef')) throw new Error('list 缺当前值')
  `);
  ok('list 暴露部件', r.ops > 0);
}
// 10 连带旧存档：nodes 里已有部件编辑时再补一条父节点，两条都在
{
  const base = { objects: [], nodes: [{ id: 'desk.top', color: '#ff0000' }] };
  const r = executeScenePatch(`room.set('desk', { color: '#123456' })`, base);
  ok('旧存档叠加父节点', nodeOf(r, 'desk.top')?.color === '#ff0000' && nodeOf(r, 'desk')?.color === '#123456');
}
// 11 部件表本身：id 唯一、body 都是真实家具节点、标签不空
{
  const ids = new Set(SCENE_PARTS.map((p) => p.id));
  ok('部件 id 唯一', ids.size === SCENE_PARTS.length);
  ok('部件 id 都是点号', SCENE_PARTS.every((p) => p.id.includes('.') && p.id === p.id.toLowerCase()));
  ok('部件标签齐全', SCENE_PARTS.every((p) => p.zh && p.en));
  ok('isScenePartId 只认表内', isScenePartId('desk.top') && !isScenePartId('desk'));
  ok('normalizeNodeEdit 认部件', normalizeNodeEdit({ id: 'tv.screen', color: '#ffffff' })?.color === '#ffffff');
  ok('normalizeNodeEdit 挡未知部件', normalizeNodeEdit({ id: 'tv.speaker', color: '#ffffff' }) === null);
}

console.log(`parts: ${pass}/${pass + fails.length}`);
if (fails.length) {
  for (const name of fails) console.log(`  失败 → ${name}`);
  process.exitCode = 1;
}
