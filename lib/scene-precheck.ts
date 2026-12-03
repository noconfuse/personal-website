/**
 * 在同一条 SSE 流里预跑 P-9 的场景代码：浏览器那次执行是异步的，
 * 等它回报时模型早就把「改好了」说出去了。这里先跑一遍，失败就打回重写。
 * 返回 null 表示代码能跑通。
 *
 * 预检必须按完整布局跑：提示词里只展示前几件，但浏览器校验的是所有物件。
 * 否则物件堆到上限时服务端以为还有空位，P-9 就会对着失败的工具调用说「改好了」。
 */
import type { RoomContext } from './robot-prompts';
import { MAX_SCENE_CODE_CHARS, validateSceneResult, type SceneMood, type SceneObjectKind } from '../components/room/scene-descriptors';
import { executeScenePatch, type SceneBase } from '../components/room/scene-engine';

export function sceneBlockedReason(name: string, argsJson: string, room: RoomContext | undefined, locale: 'zh' | 'en'): string | null {
  if (name !== 'room_code') return null;
  const zh = locale === 'zh';
  let code = '';
  let note = '';
  try {
    const args = JSON.parse(argsJson || '{}') as { code?: unknown; note?: unknown };
    code = typeof args.code === 'string' ? args.code : '';
    note = typeof args.note === 'string' ? args.note : '';
  } catch {
    return zh ? '失败：场景代码参数格式不对，什么都没加。' : 'Failed: malformed scene code; nothing was added.';
  }
  if (!code.trim()) return zh ? '失败：没有场景代码，什么都没加。' : 'Failed: no scene code; nothing was added.';
  if (code.length > MAX_SCENE_CODE_CHARS) {
    return zh
      ? `失败：场景代码 ${code.length} 字符，超过 ${MAX_SCENE_CODE_CHARS} 上限，什么都没加。`
      : `Failed: ${code.length} characters exceeds the ${MAX_SCENE_CODE_CHARS}-character scene limit; nothing was added.`;
  }
  const visibleObjects = room?.sceneObjects ?? [];
  const allObjectIds = room?.sceneObjectIds ?? visibleObjects.flatMap((item) => item.id ? [item.id] : []);
  const byId = new Map(visibleObjects.map((item) => [item.id, item]));
  const base: SceneBase = {
    objects: allObjectIds.map((id) => {
      const known = byId.get(id);
      return {
        id,
        kind: (known?.kind ?? 'box') as SceneObjectKind,
        text: known?.text,
        color: known?.color,
        position: (known?.position?.length === 3 ? known.position : [0, 1.4, -2]) as [number, number, number],
      };
    }),
    animations: (room?.sceneAnimIds ?? []).map((id) => ({ id, type: 'float' as const })),
    edits: room?.sceneFixed ?? [],
    lamps: room?.sceneLamps ?? [],
    mood: (room?.sceneMood as SceneMood) ?? 'default',
  };
  try {
    validateSceneResult(executeScenePatch(code, base), code, note);
    return null;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    if (detail.includes('物件太多')) {
      return zh
        ? `失败：屋里已经放满物件了（${detail}），什么都没加。先用 room.remove(id) 腾出位置，再重新执行；没腾出位置就不许说改好了。`
        : `Failed: the room is full (${detail}); nothing was added. Call room.remove(id) to free a slot, then run the patch again; do not claim it worked until then.`;
    }
    return zh
      ? `失败：这段场景代码没能执行（${detail.slice(0, 120)}），什么都没加。用 room.cone()/room.box() 这类工厂创建对象再 room.add(obj)，改固定结构用 room.style(id,{...})，改原有的灯用 room.lamp(id,{...})；别传只有 shape 的对象。改好后重新执行一遍。`
      : `Failed: this scene code did not run (${detail.slice(0, 120)}); nothing was added. Create objects with factories like room.cone()/room.box() then room.add(obj), use room.style(id,{...}) for fixed surfaces or room.lamp(id,{...}) for built-in lamps; do not pass a bare object with only shape. Fix it and execute again.`;
  }
}
