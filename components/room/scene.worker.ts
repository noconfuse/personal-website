import { executeScenePatch, type SceneBase } from './scene-engine';

type WorkerRequest = { id: number; code: string; base: SceneBase };

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { id, code, base } = event.data;
  try {
    const result = executeScenePatch(code, base);
    self.postMessage({ id, ok: true, result });
  } catch (error) {
    self.postMessage({ id, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
};
