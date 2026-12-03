'use client';

import {
  assertSceneCode,
  validateSceneResult,
  type SceneRunResult,
} from './scene-descriptors';

type WorkerResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

/** 当前生效布局；P-9 的代码在这上面打补丁，旧物件不用重写 */
type SceneBase = Pick<SceneRunResult, 'objects' | 'animations' | 'edits' | 'lamps' | 'mood'> | null;

let worker: Worker | null = null;
let pending: { id: number; resolve: (value: unknown) => void; reject: (error: Error) => void } | null = null;
let counter = 0;

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./scene.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const active = pending;
    if (!active || active.id !== event.data.id) return;
    pending = null;
    if (event.data.ok) active.resolve(event.data.result);
    else active.reject(new Error(event.data.error));
  };
  worker.onerror = (event) => {
    const active = pending;
    if (!active) return;
    pending = null;
    active.reject(new Error(event.message || '场景沙箱运行失败。'));
  };
  return worker;
}

/** 执行 P-9 生成的场景代码。代码跑在 Worker 里，主线程只接收序列化后的物件描述。 */
export function runSceneCode(code: string, note = '', base: SceneBase = null): Promise<SceneRunResult> {
  assertSceneCode(code);
  const id = ++counter;
  const instance = getWorker();
  return new Promise<SceneRunResult>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      if (pending?.id === id) {
        pending = null;
        instance.terminate();
        worker = null;
      }
      reject(new Error('场景代码运行超时。'));
    }, 4000);

    pending = {
      id,
      resolve: (value) => {
        window.clearTimeout(timer);
        try {
          resolve(validateSceneResult(value, code, note));
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      },
      reject: (error) => {
        window.clearTimeout(timer);
        reject(error);
      },
    };
    instance.postMessage({ id, code, base });
  });
}
