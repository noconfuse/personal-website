/**
 * 跨实例共享存储：配置 UPSTASH_REDIS_REST_* 后走云端，否则进程内降级。
 * 只给服务端 API 路由用——客户端读房间状态仍走 localStorage。
 *
 * 这里直接用 Upstash 的 REST 接口（一次 HTTP 请求 = 一条 Redis 命令），
 * 不引第三方 SDK，免得给这个几乎静态的站多加一份依赖。
 */

type Entry = { value: string; expires: number };

const memory = new Map<string, Entry>();
const url = process.env.UPSTASH_REDIS_REST_URL ?? '';
const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? '';

export const sharedStoreConfigured = Boolean(url && token);

function prune(): void {
  if (memory.size < 1500) return;
  const now = Date.now();
  memory.forEach((entry, key) => {
    if (entry.expires !== Number.POSITIVE_INFINITY && entry.expires <= now) memory.delete(key);
  });
}

function memoryGet(key: string): string | null {
  const entry = memory.get(key);
  if (!entry) return null;
  if (entry.expires !== Number.POSITIVE_INFINITY && entry.expires <= nowMs()) {
    memory.delete(key);
    return null;
  }
  return entry.value;
}

function nowMs(): number {
  return Date.now();
}

function memorySet(key: string, value: string, ttlSeconds?: number): void {
  prune();
  memory.set(key, {
    value,
    expires: ttlSeconds && ttlSeconds > 0 ? nowMs() + ttlSeconds * 1000 : Number.POSITIVE_INFINITY,
  });
}

type CommandReply<T> = { ok: boolean; result: T | null };

/**
 * ok=false 表示请求本身失败；result=null 只表示 Redis 返回了 nil（比如 SET NX 没抢到）。
 * 两者必须分开，否则 Upstash 抖动会被当成「锁被别人占着」，整站都聊不了。
 */
async function commandRaw<T>(args: Array<string | number>): Promise<CommandReply<T>> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
      cache: 'no-store',
    });
    if (!response.ok) return { ok: false, result: null };
    const data = (await response.json()) as { result?: T };
    return { ok: true, result: data.result ?? null };
  } catch {
    return { ok: false, result: null };
  }
}

async function command<T>(args: Array<string | number>): Promise<T | null> {
  const reply = await commandRaw<T>(args);
  return reply.result;
}

/** 云端失败时退回本地内存：宁可限流口径松一点，也不要让 P-9 整体不可用 */
export async function storeGet(key: string): Promise<string | null> {
  if (sharedStoreConfigured) {
    const result = await command<string | null>(['GET', key]);
    if (result !== null) return result;
  }
  return memoryGet(key);
}

export async function storeSet(key: string, value: string, ttlSeconds?: number): Promise<void> {
  memorySet(key, value, ttlSeconds);
  if (sharedStoreConfigured) {
    await command(ttlSeconds && ttlSeconds > 0
      ? ['SET', key, value, 'EX', ttlSeconds]
      : ['SET', key, value]);
  }
}

/** 计数器，无 TTL（信号总数、token 计费账本都靠它） */
export async function storeIncr(key: string): Promise<number> {
  if (sharedStoreConfigured) {
    const result = await command<number>(['INCR', key]);
    if (typeof result === 'number') return result;
  }
  const next = Number(memoryGet(key) ?? 0) + 1;
  memorySet(key, String(next));
  return next;
}

/** 只认第一次：访客 24 小时去重、同 IP 单在途锁都用它 */
export async function storeSetOnce(key: string, value: string, ttlSeconds: number): Promise<boolean> {
  if (sharedStoreConfigured) {
    const reply = await commandRaw<string | null>(['SET', key, value, 'NX', 'EX', ttlSeconds]);
    if (reply.ok) return reply.result === 'OK';
    // 云端请求失败才落到这里：退回进程内锁，宁可口径松一点也别把用户挡在门外
  }
  if (memoryGet(key) !== null) return false;
  memorySet(key, value, ttlSeconds);
  return true;
}

export async function storeDel(key: string): Promise<void> {
  memory.delete(key);
  if (sharedStoreConfigured) await command(['DEL', key]);
}
