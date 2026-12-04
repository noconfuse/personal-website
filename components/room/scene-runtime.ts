'use client';

import {
  assertSceneCode,
  validateSceneResult,
  type SceneRunResult,
} from './scene-descriptors';
import type { SceneBase } from './scene-engine';

type WorkerResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

/** 当前生效布局；P-9 的代码在这上面打补丁，旧物件不用重写 */

let worker: Worker | null = null;
let pending: { id: number; resolve: (value: unknown) => void; reject: (error: Error) => void } | null = null;
let counter = 0;
/**
 * 连续超时次数。4 秒在本地开发里太紧：worker 是从模块图现场编译出来的，
 * 第一次点「装饰」常常就差那么一两秒。一次超时先留着 worker 再给机会，
 * 连着两次才认为真的卡死并杀掉重建。
 */
let timeouts = 0;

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
      if (pending?.id === id) pending = null;
      timeouts += 1;
      if (timeouts >= 2) {
        instance.terminate();
        worker = null;
        timeouts = 0;
      }
      reject(new Error('场景代码运行超时。'));
    }, 8000);

    pending = {
      id,
      resolve: (value) => {
        window.clearTimeout(timer);
        timeouts = 0;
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
