/**
 * 在同一条 SSE 流里预跑 P-9 的场景代码：浏览器那次执行是异步的，
 * 等它回报时模型早就把「改好了」说出去了。这里先跑一遍，失败就打回重写。
 * 返回 null 表示代码能跑通。
 *
 * 预检必须按完整布局跑：提示词里只展示前几件，但浏览器校验的是所有物件。
 * 否则物件堆到上限时服务端以为还有空位，P-9 就会对着失败的工具调用说「改好了」。
 */
import type { RoomContext } from './robot-prompts';
import {
  MAX_SCENE_CODE_CHARS, assertSceneCode, validateSceneResult,
  type SceneMood, type SceneObjectKind,
} from '../components/room/scene-descriptors';
import { executeScenePatch, type SceneBase } from '../components/room/scene-engine';
import { screenOf } from './scene-manifest';

/** 从 roomContext 还原出引擎要的 base：预检和落点回传必须共用同一份，否则会算出两个位置 */
function sceneBaseFromRoom(room: RoomContext | undefined): NonNullable<SceneBase> {
  const visibleObjects = room?.sceneObjects ?? [];
  const allObjectIds = room?.sceneObjectIds ?? visibleObjects.flatMap((item) => item.id ? [item.id] : []);
  const byId = new Map(visibleObjects.map((item) => [item.id, item]));
  return {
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
    nodes: room?.sceneNodes ?? [],
    mood: (room?.sceneMood as SceneMood) ?? 'default',
  };
}

/**
 * 把这次真正落在哪儿告诉模型。
 *
 * 之前工具只回「补丁已应用」，模型不知道东西落在哪，只能凭自己写的意图和失败文案编方位——
 * 「放到杂物堆顶上、低头看左手边」就是这么来的，画面里树其实立在正前方。
 * 落点由引擎算完回传，模型才有一致的事实可说。
 */
export function scenePlacementNote(name: string, argsJson: string, room: RoomContext | undefined, locale: 'zh' | 'en'): string | null {
  if (name !== 'room_code') return null;
  let code = '';
  try {
    code = String((JSON.parse(argsJson || '{}') as { code?: unknown }).code ?? '');
  } catch { return null; }
  if (!code.trim()) return null;
  const base = sceneBaseFromRoom(room);
  const baseIds = new Set(base.objects.map((o) => o.id));
  let result;
  try { result = validateSceneResult(executeScenePatch(code, base), code, undefined); }
  catch { return null; }

  // 本次代码里显式写过的 id 也算「这一轮碰过的物件」：模型常常用已有 id 覆盖 add，
  // 只看新 id 会把落点回传整条丢掉，它又回去编「杂物堆上面」。
  const touchedIds = new Set<string>();
  for (const match of Array.from(code.matchAll(/\bid\s*:\s*['"]([^'"]{1,64})['"]/g))) touchedIds.add(match[1]);
  // group 的零件坐标是局部的，只有顶层物件的 position 才是世界坐标
  const added = result.objects.filter((o) =>
    !(o as { group?: string }).group && (touchedIds.has(o.id) || !baseIds.has(o.id)));
  if (!added.length) return null;
  const zh = locale === 'zh';
  const lane = (sx: number) => sx < -0.45 ? (zh ? '画面最左边' : 'far left of the frame')
    : sx < -0.15 ? (zh ? '画面左边' : 'left of the frame')
      : sx > 0.45 ? (zh ? '画面最右边' : 'far right of the frame')
        : sx > 0.15 ? (zh ? '画面右边' : 'right of the frame')
          : (zh ? '画面正中' : 'centre of the frame');
  const lines = added.slice(0, 4).map((o) => {
    // 氛围效果没有「方位」可说，告诉模型别把粒子也当摆件描述
    if (o.kind === 'particles' || o.kind === 'light' || o.kind === 'spot') {
      return zh ? `${o.kind} 是氛围效果，不占位，不用报方位` : `${o.kind} is atmosphere, takes no space — do not describe a position`;
    }
    const [x, y, z] = o.position;
    const h = o.height ?? (o.radius ? o.radius * 2 : 0.3);
    const s = screenOf([x, y + h / 2, z]);
    const high = y < 0.3 ? (zh ? '地面上' : 'on the floor')
      : y < 1.2 ? (zh ? '半高处' : 'at mid height')
        : (zh ? '高处' : 'high up');
    return s.visible
      ? `${lane(s.x)}、${high}（横向 ${s.x.toFixed(2)}，看得见）`
      : `${lane(s.x)}、${high}（横向 ${s.x.toFixed(2)}，看不见——别声称玩家能看到）`;
  });
  return zh
    ? `实际落点：${lines.join('；')}。按这些落点如实描述方位，不要说别的方位或载体。`
    : `Actual landing: ${lines.join('; ')}. Describe the position exactly as landed; do not name another side or carrier.`;
}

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
  // 浏览器 Worker 用同一条规则拦禁用 API；这里必须先拦，否则浏览器执行失败、P-9 却说改好了。
  try {
    assertSceneCode(code);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return zh
      ? `失败：这段场景代码没能通过沙箱检查（${detail.slice(0, 80)}），浏览器一条都不会执行，什么都没加。别再用 document/window/localStorage/fetch/import 这类 API，只用 room.*；改好后重新执行。`
      : `Failed: this scene code was rejected by the sandbox (${detail.slice(0, 80)}); the browser will not execute a single line, nothing was added. Use only room.* — no document/window/localStorage/fetch/import; fix it and execute again.`;
  }
  const base = sceneBaseFromRoom(room);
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
      ? `失败：这段场景代码没能执行（${detail.slice(0, 120)}），什么都没加。新增物件用 room.add(room.cone()/room.box() 这类工厂)；改屋里原有的东西用 room.set(id,{...})，改什么用 room.list() 查 id 和可用属性；别传只有 shape 的裸对象。改好后重新执行一遍。`
      : `Failed: this scene code did not run (${detail.slice(0, 120)}); nothing was added. Add objects with room.add(room.cone()/room.box() factories); change anything already in the room with room.set(id,{...}) — call room.list() for ids and allowed props; do not pass a bare object with only shape. Fix it and execute again.`;
  }
}
