import type { SceneAnimDesc, SceneObjectDesc, SceneObjectKind, Vec3 } from './scene-descriptors';

type WorkerRequest = { id: number; code: string };

const objects: SceneObjectDesc[] = [];
const animations: SceneAnimDesc[] = [];
let seq = 0;

function nextId(prefix: string): string {
  seq += 1;
  return `${prefix}-${seq}`;
}

function position(opts: Record<string, unknown>): Vec3 {
  const value = opts.position;
  if (Array.isArray(value) && value.length === 3) return [Number(value[0]) || 0, Number(value[1]) || 0, Number(value[2]) || 0];
  return [0, 1.4, -2];
}

/** 没写 draw 时按类型给一个默认耗电：灯最费，霓虹文字次之，普通摆件最少 */
function defaultDraw(kind: SceneObjectKind): number {
  if (kind === 'light') return 0.5;
  if (kind === 'text3d') return 0.4;
  return 0.1;
}

function make(kind: SceneObjectKind, opts: Record<string, unknown>): SceneObjectDesc {
  const id = typeof opts.id === 'string' && opts.id ? opts.id : nextId(kind);
  const desc: SceneObjectDesc = {
    id,
    kind,
    position: position(opts),
    color: typeof opts.color === 'string' ? opts.color : '#8fd8ff',
    draw: opts.draw === undefined ? defaultDraw(kind) : Number(opts.draw) || 0,
  };
  if (Array.isArray(opts.rotation) && opts.rotation.length === 3) {
    desc.rotation = [Number(opts.rotation[0]) || 0, Number(opts.rotation[1]) || 0, Number(opts.rotation[2]) || 0];
  }
  if (opts.scale !== undefined) desc.scale = opts.scale as SceneObjectDesc['scale'];
  if (kind === 'text3d') {
    desc.text = String(opts.text ?? '');
    desc.size = Number(opts.size) || 0.5;
    desc.glow = Number(opts.glow) || 1;
  }
  if (kind === 'box') {
    desc.width = Number(opts.width) || 0.4;
    desc.height = Number(opts.height) || 0.4;
    desc.depth = Number(opts.depth) || 0.1;
  }
  if (kind === 'sphere' || kind === 'torus') {
    desc.radius = Number(opts.radius) || 0.3;
    if (kind === 'torus') desc.tube = Number(opts.tube) || 0.05;
  }
  if (kind === 'light') desc.intensity = Number(opts.intensity) || 1;
  return desc;
}

const room = Object.freeze({
  text3d: (text: string, opts: Record<string, unknown> = {}) => make('text3d', { ...opts, text }),
  box: (opts: Record<string, unknown> = {}) => make('box', opts),
  sphere: (opts: Record<string, unknown> = {}) => make('sphere', opts),
  torus: (opts: Record<string, unknown> = {}) => make('torus', opts),
  light: (opts: Record<string, unknown> = {}) => make('light', opts),
  add: (desc: SceneObjectDesc) => {
    objects.push(desc);
    return desc;
  },
  animate: (target: SceneObjectDesc | string, spec: Omit<SceneAnimDesc, 'id'> & { id?: string }) => {
    const id = typeof target === 'string' ? target : target.id;
    animations.push({ ...spec, id });
    return id;
  },
});

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { id, code } = event.data;
  objects.length = 0;
  animations.length = 0;
  seq = 0;
  try {
    const run = new Function(
      'room', 'window', 'document', 'fetch', 'XMLHttpRequest', 'WebSocket',
      'localStorage', 'indexedDB', 'importScripts', 'process', 'require', 'globalThis', 'self',
      `"use strict";\n${code}`,
    );
    run(room, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined);
    self.postMessage({ id, ok: true, result: { objects: [...objects], animations: [...animations] } });
  } catch (error) {
    self.postMessage({ id, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
};
