/**
 * 落点回传回归：场景校验必须透传 group/parent/placedAt 这些元数据，
 * 否则 scenePlacementNote 会把 group 零件的局部坐标 [0,0.6,0] 当成世界坐标，
 * 回报成「画面正中」，模型据此把「床前面」说成「放正中」。
 */
import { executeScenePatch } from '../components/room/scene-engine';
import { validateSceneResult } from '../components/room/scene-descriptors';
import { scenePlacementNote } from '../lib/scene-precheck';
import type { RoomContext } from '../lib/robot-prompts';

let pass = 0;
const fails: string[] = [];
function ok(name: string, cond: boolean, msg = '') {
  if (cond) pass += 1;
  else fails.push(`${name}${msg ? ` → ${msg}` : ''}`);
}

const base = {
  objects: [{ id: 'old1', kind: 'box' as const, position: [1, 0.5, -2] as [number, number, number] }],
  animations: [],
  nodes: [],
  mood: 'default' as const,
};
const room = {
  sceneObjects: [{ id: 'old1', kind: 'box', position: [1, 0.5, -2] }],
  sceneObjectIds: ['old1'],
  sceneNodes: [],
  sceneMood: 'default',
  sceneAnimIds: [],
} as unknown as RoomContext;

// 1 group 零件的局部坐标不能被当成世界落点
{
  const code = `const g = room.group({id:'xmas', near:'bed', side:'front', size:1.1}); room.add(room.cone({height:1.2,radiusBottom:0.4}), {group:'xmas', offset:[0,0.6,0]});`;
  const validated = validateSceneResult(executeScenePatch(code, base), code, undefined);
  const cone = validated.objects.find((o) => o.kind === 'cone');
  ok('校验透传 group 字段', cone?.group === 'xmas', JSON.stringify(cone));
  const note = scenePlacementNote('room_code', JSON.stringify({ code }), room, 'zh') ?? '';
  ok('落点回传只有一条', (note.match(/横向/g) ?? []).length === 1, note);
  ok('落点回传不含画面正中', !note.includes('画面正中'), note);
  ok('near bed 落画面左侧', note.includes('画面最左边') || note.includes('画面左边'), note);
}

// 2 above / dir 的 placedAt、parent 元数据也要透传
{
  const code = `room.add(room.cone({height:1,radiusBottom:0.3}), {id:'lamp1', above:'desk', height:0.3});`;
  const validated = validateSceneResult(executeScenePatch(code, base), code, undefined);
  const lamp = validated.objects.find((o) => o.id === 'lamp1');
  ok('校验透传 parent', lamp?.parent === 'desk.top', JSON.stringify(lamp));
  ok('校验透传 placedAt', lamp?.placedAt === 'above', JSON.stringify(lamp));
}

console.log(`landing-note: ${pass}/${pass + fails.length}`);
if (fails.length) {
  for (const f of fails) console.log('  失败 →', f);
  process.exitCode = 1;
}
