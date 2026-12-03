import { createHash } from 'node:crypto';
import { NextRequest } from 'next/server';
import { executeTool, getSystemPrompt, roomToolDefinitions, toolDefinitions, type ChatMessage, type ToolDefinition } from '@/lib/ai';
import { getRobotSystemPrompt, type RoomContext } from '@/lib/robot-prompts';
import { MESSAGE_TOKEN_BUDGET, RECENT_TOKEN_BUDGET, SUMMARY_TOKEN_BUDGET, estimateTokens, keepRecentByTokens, truncateByTokens } from '@/lib/token-budget';
import { MAX_PROGRAM_CODE_CHARS, normalizeProgramFile } from '@/lib/program-files';
import { findToolkitEntry } from '@/lib/toolkit-catalog';
import {
  FIXED_STYLE_TARGETS, LAMP_BEAMS, LAMP_MATERIALS, LAMP_SHAPES, LAMP_TARGETS,
  MAX_SCENE_ANIMATIONS, MAX_SCENE_CODE_CHARS, MAX_SCENE_OBJECTS, SCENE_MOODS,
  type SceneFixedEdit, type SceneLampEdit, type SceneMood,
} from '@/components/room/scene-descriptors';
import { sceneBlockedReason } from '@/lib/scene-precheck';
import { storeDel, storeGet, storeIncr, storeSet, storeSetOnce } from '@/lib/shared-store';

export const runtime = 'nodejs';
export const maxDuration = 60;

const DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions';
const MODEL = 'deepseek-chat';
/** 防止模型无限连环调工具 */
const MAX_TOOL_ROUNDS = 3;
/** 上游单次请求的上限：超时就当失败，别让整个请求悬着 */
const UPSTREAM_TIMEOUT_MS = 45_000;
/** 三次尝试共享的总预算，留 10 秒给 Next 收尾，别撞 maxDuration */
const UPSTREAM_DEADLINE_MS = 50_000;
const UPSTREAM_ATTEMPTS = 3;
/** 复杂网页/程序的代码会很长，1200 会把工具参数截断，导致文件根本没写进去 */
const UPSTREAM_MAX_TOKENS = 8192;
/** 限流：IP 维度，每分钟 6 次 / 每天 60 次；token 另按滚动 1 小时、24 小时预算算 */
type TokenCharge = { at: number; tokens: number };
type RateBucket = {
  minute: number; minuteCount: number;
  day: number; dayCount: number;
  charges: TokenCharge[];
};
/** 同一 IP 同时只允许一个在途请求，防止连点导致重复执行工具 */
const INFLIGHT_TTL_SECONDS = 90;
const MINUTE_LIMIT = 6;
const DAY_LIMIT = 60;
function positiveEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}
function positiveFloatEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
/**
 * 输入 token 比输出便宜得多：全额计入会让「你好」也吃掉 4k 系统提示词，
 * 5 条短消息就撞小时预算。这里按权重折算，输出仍按全额计费。
 */
const INPUT_TOKEN_WEIGHT = positiveFloatEnv('P9_INPUT_TOKEN_WEIGHT', 0.25);
/** 按折算后的计费 token 算：日常聊天宽松，连续生成长代码仍会被挡住 */
const HOUR_TOKEN_LIMIT = positiveEnv('P9_HOUR_TOKEN_LIMIT', 60_000);
const DAY_TOKEN_LIMIT = positiveEnv('P9_DAY_TOKEN_LIMIT', 300_000);
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** charges 按时间追加，顺手丢掉超过 24 小时的旧账 */
function sumCharges(bucket: RateBucket, now: number): { hour: number; day: number } {
  const hourStart = now - HOUR_MS;
  const dayStart = now - DAY_MS;
  let firstLive = 0;
  let hour = 0;
  let day = 0;
  for (let i = 0; i < bucket.charges.length; i += 1) {
    const charge = bucket.charges[i];
    if (charge.at < dayStart) { firstLive = i + 1; continue; }
    day += charge.tokens;
    if (charge.at >= hourStart) hour += charge.tokens;
  }
  if (firstLive > 0) bucket.charges.splice(0, firstLive);
  return { hour, day };
}

function hashedIp(ip: string): string {
  return createHash('sha256').update(ip).digest('hex').slice(0, 24);
}

/** 限流账本整体存成一个 JSON；多实例共享，进程重启也不丢 */
function bucketKey(ip: string): string {
  return `p9:rate:${hashedIp(ip)}`;
}

/** 在途锁也别把明文 IP 写进 Redis */
function inflightKey(ip: string): string {
  return `p9:inflight:${hashedIp(ip)}`;
}

async function getBucket(ip: string): Promise<RateBucket> {
  const now = Date.now();
  const minute = Math.floor(now / 60_000);
  const day = Math.floor(now / DAY_MS);
  const raw = await storeGet(bucketKey(ip));
  let bucket: RateBucket;
  try {
    const parsed = raw ? JSON.parse(raw) as RateBucket : null;
    bucket = parsed && Array.isArray(parsed.charges)
      ? parsed
      : { minute, minuteCount: 0, day, dayCount: 0, charges: [] };
  } catch {
    bucket = { minute, minuteCount: 0, day, dayCount: 0, charges: [] };
  }
  if (bucket.minute !== minute) { bucket.minute = minute; bucket.minuteCount = 0; }
  if (bucket.day !== day) { bucket.day = day; bucket.dayCount = 0; }
  sumCharges(bucket, now);
  return bucket;
}

async function saveBucket(ip: string, bucket: RateBucket): Promise<void> {
  // 账本里最老的一笔最多 24 小时前，留一天余量给时钟偏差
  await storeSet(bucketKey(ip), JSON.stringify(bucket), 2 * 24 * 60 * 60);
}

async function rateLimitReason(ip: string): Promise<'minute' | 'day' | null> {
  const bucket = await getBucket(ip);
  bucket.minuteCount += 1;
  bucket.dayCount += 1;
  await saveBucket(ip, bucket);
  if (bucket.dayCount > DAY_LIMIT) return 'day';
  if (bucket.minuteCount > MINUTE_LIMIT) return 'minute';
  return null;
}

/** 输出全额、输入按权重折算；这才是真正该拿来预算的成本 */
function billableTokens(prompt: number, completion: number): number {
  return Math.ceil(completion + prompt * INPUT_TOKEN_WEIGHT);
}

/**
 * 请求发出前的预检：大上下文别等烧完了才拦。
 * 同时告诉调用方撞的是小时还是日预算，以及最早什么时候恢复。
 */
async function checkTokenBudget(ip: string, extraTokens = 0): Promise<{ reason: 'hour' | 'day' | null; retryAt: number }> {
  const bucket = await getBucket(ip);
  const now = Date.now();
  const usage = sumCharges(bucket, now);
  const hourStart = now - HOUR_MS;
  if (usage.day + extraTokens >= DAY_TOKEN_LIMIT) {
    const oldest = bucket.charges[0]?.at ?? now;
    return { reason: 'day', retryAt: oldest + DAY_MS };
  }
  if (usage.hour + extraTokens >= HOUR_TOKEN_LIMIT) {
    const oldestHourCharge = bucket.charges.find((charge) => charge.at >= hourStart)?.at ?? now;
    return { reason: 'hour', retryAt: oldestHourCharge + HOUR_MS };
  }
  return { reason: null, retryAt: 0 };
}

function budgetError(reason: 'hour' | 'day', retryAt: number, locale: 'zh' | 'en'): string {
  if (reason === 'day') {
    return locale === 'zh' ? '今天的额度用完了，明天再来找我吧。' : 'Today’s token budget is used up. Come back tomorrow.';
  }
  const time = new Date(retryAt).toLocaleTimeString(locale === 'zh' ? 'zh-CN' : 'en-US', {
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
  return locale === 'zh'
    ? `这一小时的额度用完了，约 ${time} 恢复。`
    : `The hourly token budget is used up. Back around ${time}.`;
}

async function chargeTokens(ip: string, tokens: number): Promise<void> {
  if (!Number.isFinite(tokens) || tokens <= 0) return;
  const bucket = await getBucket(ip);
  bucket.charges.push({ at: Date.now(), tokens: Math.ceil(tokens) });
  await saveBucket(ip, bucket);
}

/** SET NX：多实例也只有第一个能拿到在途锁 */
function acquireSlot(ip: string): Promise<boolean> {
  return storeSetOnce(inflightKey(ip), '1', INFLIGHT_TTL_SECONDS);
}

function releaseSlot(ip: string): Promise<void> {
  return storeDel(inflightKey(ip));
}

function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const requestHost = request.headers.get('host') ?? request.headers.get('x-forwarded-host') ?? '';
    if (originHost === requestHost) return true;
    const allowed = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((value) => value.trim()).filter(Boolean);
    return allowed.includes(originHost);
  } catch {
    return false;
  }
}

function sanitizeMessages(input: unknown): ChatMessage[] {
  if (!Array.isArray(input)) return [];
  const messages = input
    .filter((msg): msg is ChatMessage => {
      if (!msg || typeof msg !== 'object') return false;
      const role = (msg as ChatMessage).role;
      const content = (msg as ChatMessage).content;
      return (role === 'user' || role === 'assistant') && typeof content === 'string';
    })
    .map((msg) => ({ role: msg.role, content: truncateByTokens(msg.content, MESSAGE_TOKEN_BUDGET) }));
  return keepRecentByTokens(messages, RECENT_TOKEN_BUDGET, 2).recent;
}

/** 客户端传来的屋内状态；只保留 P-9 需要的读数，别让外部请求塞长文本 */
function sanitizeRoomContext(input: unknown): RoomContext | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const data = input as Record<string, unknown>;
  const num = (key: string, fallback: number) => {
    const value = Number(data[key]);
    return Number.isFinite(value) ? value : fallback;
  };
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  const logs = Array.isArray(data.logs)
    ? data.logs.slice(0, 8).map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const item = entry as Record<string, unknown>;
      return {
        day: typeof item.day === 'string' ? item.day.slice(0, 32) : '',
        title: typeof item.title === 'string' ? item.title.slice(0, 120) : '',
        detail: typeof item.detail === 'string' ? item.detail.slice(0, 240) : '',
      };
    }).filter((entry): entry is { day: string; title: string; detail: string } => Boolean(entry))
    : [];
  const worldInput = data.world && typeof data.world === 'object' ? data.world as Record<string, unknown> : null;
  const enumStr = (value: unknown, allowed: string[], fallback: string) => (
    typeof value === 'string' && allowed.includes(value) ? value : fallback
  );
  const world = worldInput ? {
    door: enumStr(worldInput.door, ['locked', 'open'], 'locked'),
    safe: enumStr(worldInput.safe, ['locked', 'open'], 'locked'),
    safeCodeKnown: Boolean(worldInput.safeCodeKnown),
    key: enumStr(worldInput.key, ['missing', 'held', 'used'], 'missing'),
    drawer: enumStr(worldInput.drawer, ['closed', 'open'], 'closed'),
    radio: enumStr(worldInput.radio, ['silent', 'tuned'], 'silent'),
    fuse: enumStr(worldInput.fuse, ['missing', 'held', 'installed'], 'missing'),
    computerOn: Boolean(worldInput.computerOn),
    discovered: Array.isArray(worldInput.discovered)
      ? worldInput.discovered.filter((item): item is string => typeof item === 'string').slice(0, 40).map((item) => item.slice(0, 40))
      : [],
  } : undefined;
  const events = Array.isArray(data.events)
    ? data.events.slice(0, 8).map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const item = entry as Record<string, unknown>;
      if (typeof item.target !== 'string') return null;
      return {
        at: typeof item.at === 'string' ? item.at.slice(0, 32) : '',
        kind: enumStr(item.kind, ['inspect', 'interact', 'attempt', 'discover', 'system', 'control'], 'inspect'),
        target: item.target.slice(0, 40),
        detail: typeof item.detail === 'string' ? item.detail.slice(0, 160) : '',
      };
    }).filter((entry): entry is { at: string; kind: string; target: string; detail: string } => Boolean(entry))
    : undefined;
  const pcInput = data.pc && typeof data.pc === 'object' ? data.pc as Record<string, unknown> : null;
  const pc = pcInput ? {
    musicPlaying: Boolean(pcInput.musicPlaying),
    track: typeof pcInput.track === 'string' ? pcInput.track.slice(0, 80) : undefined,
    artist: typeof pcInput.artist === 'string' ? pcInput.artist.slice(0, 60) : undefined,
    tracks: Math.min(999, Math.max(0, Math.floor(Number(pcInput.tracks) || 0))),
    battery: clamp(Math.round(Number(pcInput.battery) || 0), 0, 100),
    link: Boolean(pcInput.link),
    volume: clamp(Math.round(Number(pcInput.volume) || 0), 0, 100),
  } : undefined;
  const rawMood = typeof data.sceneMood === 'string' ? data.sceneMood.toLowerCase() : '';
  const sceneMood = (SCENE_MOODS as readonly string[]).includes(rawMood) ? rawMood as SceneMood : undefined;
  const rawVersion = typeof data.sceneVersion === 'string' ? data.sceneVersion : '';
  const sceneVersion = /^v\d{1,4}$/.test(rawVersion) ? rawVersion.slice(0, 6) : undefined;
  const sceneVersionCount = clamp(Math.floor(num('sceneVersionCount', 0)), 0, 20);
  const sceneReverted = typeof data.sceneReverted === 'boolean' ? data.sceneReverted : false;
  const sceneMap = typeof data.sceneMap === 'string' ? data.sceneMap.slice(0, 1400) : undefined;
  // 完整 id 列表只给服务端预检用，不进提示词；否则物件多了会把对话撑爆
  const readIds = (value: unknown, max: number): string[] | undefined => Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(entry)).slice(0, max)
    : undefined;
  const sceneObjectIds = readIds(data.sceneObjectIds, MAX_SCENE_OBJECTS + 20);
  const sceneAnimIds = readIds(data.sceneAnimIds, MAX_SCENE_ANIMATIONS + 20);
  const sceneFixed: SceneFixedEdit[] = [];
  const fixedSeen = new Set<string>();
  if (Array.isArray(data.sceneFixed)) {
    for (const entry of data.sceneFixed) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      const id = typeof item.id === 'string' ? FIXED_STYLE_TARGETS.find((target) => target === item.id) : undefined;
      if (!id || fixedSeen.has(id)) continue;
      const edit: SceneFixedEdit = { id };
      if (typeof item.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.color)) edit.color = item.color;
      if (item.opacity !== undefined) {
        const value = Number(item.opacity);
        if (Number.isFinite(value)) edit.opacity = clamp(value, 0.1, 1);
      }
      if (item.open !== undefined) {
        const value = Number(item.open);
        if (Number.isFinite(value)) edit.open = clamp(value, 0, 1);
      }
      if (edit.color === undefined && edit.opacity === undefined && edit.open === undefined) continue;
      sceneFixed.push(edit);
      fixedSeen.add(id);
    }
  }
  const sceneLamps: SceneLampEdit[] = [];
  const lampSeen = new Set<string>();
  if (Array.isArray(data.sceneLamps)) {
    for (const entry of data.sceneLamps) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      const id = typeof item.id === 'string' ? LAMP_TARGETS.find((target) => target === item.id) : undefined;
      if (!id || lampSeen.has(id)) continue;
      const edit: SceneLampEdit = { id };
      if (typeof item.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.color)) edit.color = item.color;
      if (item.intensity !== undefined) {
        const value = Number(item.intensity);
        if (Number.isFinite(value)) edit.intensity = clamp(value, 0, 2);
      }
      if (id === 'ceiling') {
        if (typeof item.beam === 'string' && (LAMP_BEAMS as readonly string[]).includes(item.beam.toLowerCase())) edit.beam = item.beam.toLowerCase() as SceneLampEdit['beam'];
        if (typeof item.shape === 'string' && (LAMP_SHAPES as readonly string[]).includes(item.shape.toLowerCase())) edit.shape = item.shape.toLowerCase() as SceneLampEdit['shape'];
        if (typeof item.material === 'string' && (LAMP_MATERIALS as readonly string[]).includes(item.material.toLowerCase())) edit.material = item.material.toLowerCase() as SceneLampEdit['material'];
      }
      if (edit.color === undefined && edit.intensity === undefined && edit.beam === undefined && edit.shape === undefined && edit.material === undefined) continue;
      sceneLamps.push(edit);
      lampSeen.add(id);
    }
  }
  const sceneObjects = Array.isArray(data.sceneObjects)
    ? data.sceneObjects.slice(0, 20).map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const item = entry as Record<string, unknown>;
      const id = typeof item.id === 'string' ? item.id.slice(0, 48) : '';
      if (!id) return null;
      return {
        id,
        kind: enumStr(item.kind, [
          'text3d', 'box', 'sphere', 'torus', 'light', 'spot',
          'cylinder', 'cone', 'plane', 'crystal', 'poster', 'particles',
        ], 'box'),
        text: typeof item.text === 'string' ? item.text.slice(0, 24) : undefined,
        color: typeof item.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.color) ? item.color : undefined,
        position: Array.isArray(item.position)
          ? item.position.slice(0, 3).map((value) => clamp(Number(value) || 0, -3, 3))
          : [],
      };
    }).filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
    : undefined;
  return {
    day: typeof data.day === 'string' ? data.day.slice(0, 32) : undefined,
    power: clamp(num('power', 0), 0, 100),
    water: clamp(num('water', 0), 0, 999),
    food: clamp(num('food', 0), 0, 999),
    boatVisits: clamp(Math.floor(num('boatVisits', 0)), 0, 9999),
    shared: clamp(Math.floor(num('shared', 0)), 0, 9999),
    followChargesLeft: clamp(Math.floor(num('followChargesLeft', 0)), 0, 5),
    sceneDraw: clamp(num('sceneDraw', 0), 0, 4),
    sceneFixed,
    sceneLamps,
    sceneMood,
    sceneVersion,
    sceneVersionCount,
    sceneReverted,
    sceneMap,
    sceneObjects,
    sceneObjectCount: sceneObjectIds?.length ?? sceneObjects?.length,
    sceneObjectIds,
    sceneAnimIds,
    lightLevel: clamp(num('lightLevel', 0), 0, 2),
    lightMax: clamp(num('lightMax', 2), 0, 2),
    robotOn: Boolean(data.robotOn),
    pendingChoice: Boolean(data.pendingChoice),
    world,
    events,
    logs,
    pc,
  };
}

function deepseekBody(messages: ChatMessage[], stream: boolean, tools: ToolDefinition[] = toolDefinitions) {
  return JSON.stringify({
    model: MODEL, messages, stream, temperature: 0.85, max_tokens: UPSTREAM_MAX_TOKENS,
    ...(stream ? { stream_options: { include_usage: true } } : {}),
    ...(tools.length ? { tools } : {}),
  });
}

async function upstreamChat(messages: ChatMessage[], stream: boolean, tools: ToolDefinition[] = toolDefinitions, timeoutMs = UPSTREAM_TIMEOUT_MS) {
  return fetch(DEEPSEEK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}` },
    body: deepseekBody(messages, stream, tools),
    // 上游偶尔会挂住不返回；不给上限的话整个请求会被平台掐掉，前端只看到「请求失败」
    signal: AbortSignal.timeout(timeoutMs),
  });
}

/**
 * 上游抖一下（连接重置、网关 502）很常见。以前只重试一次，
 * 用户那两次 502 都是 17 秒左右回来，正好卡在只重试一次的窗口里。
 * 这里给三次机会，并把每次失败写进服务端日志，方便下次直接看到原因。
 */
async function upstreamChatRetry(messages: ChatMessage[], stream: boolean, tools: ToolDefinition[] = toolDefinitions) {
  const deadline = Date.now() + UPSTREAM_DEADLINE_MS;
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= UPSTREAM_ATTEMPTS; attempt += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    try {
      const response = await upstreamChat(messages, stream, tools, Math.min(UPSTREAM_TIMEOUT_MS, remaining));
      if (response.ok || response.status < 500) return response;
      // 5xx 才重试；4xx 是我们自己的问题，重试没意义
      const detail = await response.text().catch(() => '');
      lastError = new Error(`upstream ${response.status}`);
      console.error(`[api/me] upstream ${response.status} on attempt ${attempt}/${UPSTREAM_ATTEMPTS}:`, detail.slice(0, 300));
      await response.body?.cancel().catch(() => undefined);
    } catch (error) {
      lastError = error;
      console.error(`[api/me] upstream request failed on attempt ${attempt}/${UPSTREAM_ATTEMPTS}:`, error);
    }
    if (attempt < UPSTREAM_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, 350 * attempt));
  }
  throw lastError instanceof Error ? lastError : new Error('upstream failed');
}

/**
 * 模型有没有「嘴上说做了」的迹象。
 * 流式下不能撤回已经发出的字，所以只在命令型提问时先缓冲首轮文字，
 * 判断它到底有没有真的调用工具，再决定放行还是打回重做。
 */
function claimsDone(text: string, locale: 'zh' | 'en'): boolean {
  if (!text) return false;
  return locale === 'zh'
    ? /(已经|好了|放上|换上|换了|换好|换掉|开始放|正在放|关掉了|关了|关上|关机|开了|开机|调到|调好|写好|跑了|执行了)/.test(text)
    : /\b(done|switched|changed|playing|paused|turned (it )?(off|on)|shut|opened|adjusted|ran|executed|written)\b/i.test(text);
}

function looksLikeCommand(text: string, locale: 'zh' | 'en'): boolean {
  if (!text) return false;
  if (locale === 'zh') {
    if (/[?？]|吗|什么|多少|几首|哪|怎么|为什么|是不是/.test(text)) return false;
    return /(放|播|换|关|开|调|写|跑|执行|停|声音|用一下|用下|工具|压缩|去背景|去水印|二维码|合成|裁剪|加个|装个|摆个|霓虹|灯牌|装饰|场景|房间|挪|移走|装上|往左|往右)/.test(text);
  }
  if (/[?]|\b(what|which|how|why|is it|does it)\b/i.test(text)) return false;
  return /\b(play|put on|switch|change|next|prev|stop|turn|shut|open|adjust|write|run|execute|volume|music|tool|compress|background|watermark|qrcode|pdf|add|neon|decor|decorate|scene|room|move|shift|install|sign)\b/i.test(text);
}

type StreamedTurn =
  | { ok: true; content: string; toolCalls: NonNullable<ChatMessage['tool_calls']>; usage: { prompt: number; completion: number } }
  | { ok: false; status: number; detail: string };

/**
 * 直接流式请求上游：模型吐一个字就转发一个字，不再等整段回答拼完。
 * 工具调用是分片的（id / 函数名 / 参数片段），这里顺便把它们拼回完整调用。
 */
async function upstreamChatStream(
  messages: ChatMessage[],
  tools: ToolDefinition[],
  onText: (text: string) => void,
): Promise<StreamedTurn> {
  const response = await upstreamChatRetry(messages, true, tools);
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    return { ok: false, status: response.status, detail };
  }
  const reader = response.body?.getReader();
  if (!reader) return { ok: false, status: 0, detail: 'upstream returned no body' };

  const decoder = new TextDecoder();
  const calls: NonNullable<ChatMessage['tool_calls']> = [];
  let buffer = '';
  let content = '';
  let usage = { prompt: 0, completion: 0 };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      let json: Record<string, unknown>;
      try {
        json = JSON.parse(payload) as Record<string, unknown>;
      } catch {
        continue;
      }
      const usageData = json.usage as { prompt_tokens?: number; completion_tokens?: number } | undefined;
      if (usageData) {
        usage = {
          prompt: Number(usageData.prompt_tokens) || 0,
          completion: Number(usageData.completion_tokens) || 0,
        };
      }
      const choices = json.choices as Array<{ delta?: Record<string, unknown> }> | undefined;
      const delta = choices?.[0]?.delta;
      if (!delta) continue;
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content;
        onText(delta.content);
      }
      const parts = delta.tool_calls as Array<Record<string, unknown>> | undefined;
      if (!Array.isArray(parts)) continue;
      for (const part of parts) {
        const index = Math.max(0, Math.floor(Number(part.index) || 0));
        if (!calls[index]) {
          calls[index] = {
            id: `call_${index}`,
            type: 'function',
            function: { name: '', arguments: '' },
          };
        }
        const call = calls[index];
        if (typeof part.id === 'string' && part.id) call.id = part.id;
        const fn = part.function as { name?: string; arguments?: string } | undefined;
        if (typeof fn?.name === 'string') call.function.name += fn.name;
        if (typeof fn?.arguments === 'string') call.function.arguments += fn.arguments;
      }
    }
  }
  return { ok: true, content, toolCalls: calls.filter((call) => Boolean(call.function.name)), usage };
}

/**
 * 电脑指令能不能真的执行：屋里没电、蓝牙断了、电芯见底时前端会拒绝，
 * 这时候工具结果必须说「失败」，否则 P-9 会照着假结果回「已经关好了」。
 * 返回 null 表示可以执行。
 */
function pcBlockedReason(name: string, argsJson: string, room: RoomContext | undefined, locale: 'zh' | 'en'): string | null {
  if (!name.startsWith('pc_')) return null;
  const zh = locale === 'zh';
  // 超长代码必须在 executeTool 之前拦下来，否则工具会先回「写好了」，模型接着撒谎
  if (name === 'pc_write_program') {
    let code = '';
    try {
      code = String((JSON.parse(argsJson || '{}') as { code?: unknown }).code ?? '');
    } catch {
      // 参数不是 JSON 时交给 executeTool 报错
    }
    if (code.length > MAX_PROGRAM_CODE_CHARS) {
      return zh
        ? `失败：这次代码有 ${code.length} 个字符，超过单次 ${MAX_PROGRAM_CODE_CHARS} 字符上限，什么都没写。分成几次：先写主体，再往同一个文件里补上剩下的。`
        : `Failed: ${code.length} characters exceeds the ${MAX_PROGRAM_CODE_CHARS}-character limit per call; nothing was written. Split it: write the main part first, then append the rest to the same file.`;
    }
  }
  if (!room) return null;
  const power = typeof room.power === 'number' ? room.power : null;
  if (power !== null && power <= 5) {
    return zh ? '失败：屋里没电，那台电脑打不开，指令没有执行。' : 'Failed: no room power; the computer will not boot. Nothing happened.';
  }
  if (room.pc?.link === false) {
    return zh ? '失败：蓝牙链路断了，你够不到那台电脑，指令没有执行。' : 'Failed: the Bluetooth link is down; the computer is unreachable. Nothing happened.';
  }
  const battery = typeof room.pc?.battery === 'number' ? room.pc.battery : null;
  if (battery !== null && battery <= 5) {
    return zh ? '失败：那台电脑自己的电芯见底了，开不了机，指令没有执行。' : 'Failed: the computer\'s own cell is flat; it will not boot. Nothing happened.';
  }
  if (name === 'pc_shutdown' && room.world?.computerOn === false) {
    return zh ? '那台电脑本来就是关着的，屏幕是黑的。' : 'The computer was already off; its screen is dark.';
  }
  return null;
}

function roomCommandFor(name: string, argsJson: string): Record<string, unknown> | null {
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(argsJson || '{}') as Record<string, unknown>;
  } catch {
    return null;
  }
  const num = (key: string, fallback: number) => {
    const value = Number(args[key]);
    return Number.isFinite(value) ? value : fallback;
  };
  const str = (key: string) => (typeof args[key] === 'string' ? (args[key] as string).trim() : '');
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  switch (name) {
    case 'room_light': return { type: 'room.light', level: num('level', 1) };
    case 'room_flicker': return { type: 'room.flicker' };
    case 'robot_turn': return { type: 'robot.turn', degrees: num('degrees', 0) };
    case 'robot_wave': return { type: 'robot.wave' };
    case 'robot_dance': {
      const allowed = ['groove', 'bob', 'spin', 'shimmy', 'bow', 'nod'];
      const pattern = str('pattern');
      return { type: 'robot.dance', pattern: allowed.includes(pattern) ? pattern : 'groove', seconds: clamp(num('seconds', 4), 0.6, 30) };
    }
    case 'robot_face': {
      const allowed = ['neutral', 'happy', 'sad', 'angry', 'surprise', 'sleepy', 'love', 'dizzy', 'wink'];
      const face = str('face');
      const seconds = num('seconds', 0);
      return {
        type: 'robot.face',
        face: allowed.includes(face) ? face : 'neutral',
        ...(seconds > 0 ? { hold: clamp(seconds, 1, 60) } : {}),
      };
    }

    case 'pc_power_on':
      return { type: 'pc.power_on' };
    case 'pc_open_app': {
      const app = str('app');
      // 模型有时把「开电脑」写成 app=computer/desktop：那只是开机，别打开桌面
      if (['computer', 'desktop', 'pc', 'on', 'power', 'system'].includes(app.toLowerCase())) {
        return { type: 'pc.power_on' };
      }
      return app ? { type: 'pc.open', app } : null;
    }
    case 'pc_close_app': {
      const app = str('app');
      // 模型有时把「关电脑」写成 app=computer/desktop，这其实是关机
      if (['computer', 'desktop', 'pc', 'all', 'shutdown'].includes(app.toLowerCase())) {
        return { type: 'pc.shutdown' };
      }
      return app ? { type: 'pc.close', app } : null;
    }
    case 'pc_shutdown':
      return { type: 'pc.shutdown' };
    case 'pc_volume':
      return { type: 'pc.volume', level: clamp(Math.round(num('level', 70)), 0, 100) };
    case 'pc_music': {
      const allowed = ['play', 'pause', 'toggle', 'next', 'prev', 'select'];
      const action = str('action');
      if (!allowed.includes(action)) return null;
      return { type: 'pc.music', action, track: num('track', 0) || undefined };
    }
    case 'pc_terminal': {
      const command = str('command');
      return command ? { type: 'pc.terminal', command } : null;
    }
    case 'pc_open_tool': {
      const tool = str('tool');
      return findToolkitEntry(tool) ? { type: 'pc.openTool', tool } : null;
    }
    case 'pc_write_program': {
      const code = typeof args.code === 'string' ? args.code : '';
      if (!code.trim() || code.length > MAX_PROGRAM_CODE_CHARS) return null;
      // 模型爱造「程序.py」「main.js」这类路径，收敛到电脑里真能打开的文件名
      const file = normalizeProgramFile(args.file) ?? 'main.py';
      return { type: 'pc.write', file, code, run: args.run !== false };
    }
    case 'room_code': {
      const code = typeof args.code === 'string' ? args.code : '';
      if (!code.trim() || code.length > MAX_SCENE_CODE_CHARS) return null;
      const note = typeof args.note === 'string' ? args.note.slice(0, 80) : undefined;
      return { type: 'room.code', code, note };
    }
    default: return null;
  }
}

export async function POST(request: NextRequest) {
  if (!process.env.DEEPSEEK_API_KEY) {
    return Response.json({ error: '服务端未配置 DEEPSEEK_API_KEY 环境变量' }, { status: 500 });
  }

  if (!sameOrigin(request)) {
    return Response.json({ error: '来源不被允许' }, { status: 403 });
  }

  let body: { messages?: unknown; summary?: unknown; locale?: unknown; persona?: unknown; room?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: '请求格式错误' }, { status: 400 });
  }

  const locale: 'zh' | 'en' = body.locale === 'en' ? 'en' : 'zh';
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anonymous';
  const limitReason = await rateLimitReason(ip);
  if (limitReason) {
    const error = locale === 'zh'
      ? (limitReason === 'minute' ? '说太快啦，缓一分钟再聊。' : '今天聊得够多啦，让我歇会儿——明天再来找我。')
      : (limitReason === 'minute' ? 'Slow down a bit — try again in a minute.' : 'That is enough for today. Come back tomorrow.');
    return Response.json({ error }, { status: 429 });
  }
  // 在途锁放在校验前，拿不到就直接 409；拿到后所有提前返回都要记得释放
  if (!await acquireSlot(ip)) {
    return Response.json({
      error: locale === 'zh' ? '上一条还没答完，等我说完再问。' : 'Still answering the last one. Please wait.',
    }, { status: 409 });
  }
  const earlyRelease = async () => { await releaseSlot(ip); };

  const history = sanitizeMessages(body.messages);
  if (history.length === 0 || history[history.length - 1].role !== 'user') {
    await earlyRelease();
    return Response.json({ error: locale === 'zh' ? '缺少有效的对话内容' : 'No valid message to answer.' }, { status: 400 });
  }

  const totalTokens = history.reduce((sum, msg) => sum + estimateTokens(msg.content), 0);
  if (totalTokens > RECENT_TOKEN_BUDGET * 2) {
    await earlyRelease();
    return Response.json({
      error: locale === 'zh' ? '这次对话太长了，开个新对话继续聊吧。' : 'This conversation is too long. Please start a new one.',
    }, { status: 413 });
  }

  const persona = body.persona === 'robot' ? 'robot' : 'owner';
  const roomContext = persona === 'robot' ? sanitizeRoomContext(body.room) : undefined;
  const systemPrompt = persona === 'robot' ? getRobotSystemPrompt(locale, roomContext) : getSystemPrompt(locale);
  const compactSummary = typeof body.summary === 'string' ? truncateByTokens(body.summary, SUMMARY_TOKEN_BUDGET) : '';
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    ...(compactSummary ? [{ role: 'system' as const, content: `此前对话摘要（只作为上下文，不要复述）：${compactSummary}` }] : []),
    ...history,
  ];

  // 输入按权重折算后做预检，避免超大上下文一口气吃完预算
  const promptTokens = estimateTokens(systemPrompt) + estimateTokens(compactSummary) + totalTokens;
  const budget = await checkTokenBudget(ip, Math.ceil(promptTokens * INPUT_TOKEN_WEIGHT));
  if (budget.reason) {
    await earlyRelease();
    return Response.json({ error: budgetError(budget.reason, budget.retryAt, locale) }, { status: 429 });
  }

  const tools = persona === 'robot' ? roomToolDefinitions : toolDefinitions;
  const roomCommands: Record<string, unknown>[] = [];
  const encoder = new TextEncoder();
  const lastUser = [...history].reverse().find((message) => message.role === 'user')?.content ?? '';
  const commandIntent = persona === 'robot' && looksLikeCommand(lastUser, locale);

  // 流结束、抛错、客户端中途断开，都要把同一 IP 的槽位还回去
  let closed = false;
  let releasePromise: Promise<void> | null = null;
  const releaseSlotOnce = () => {
    if (!releasePromise) releasePromise = releaseSlot(ip);
    return releasePromise;
  };

  // 头已经发出去以后不能再改 HTTP 状态码，所以下面用 SSE 里的 __error 报失败。
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (payload: Record<string, unknown>) => {
        if (!closed) controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };
      const sendText = (text: string) => send({ choices: [{ index: 0, delta: { content: text }, finish_reason: null }] });

      try {
        let round = 0;
        let nudged = false;
        // eslint-disable-next-line no-constant-condition
        while (true) {
          // 上一轮可能刚把额度用完，别再开一轮烧钱
          const roundBudget = await checkTokenBudget(ip);
          if (roundBudget.reason) {
            send({ __error: budgetError(roundBudget.reason, roundBudget.retryAt, locale) });
            break;
          }
          let roundEmitted = false;
          let buffered = '';
          // 命令型提问的首轮先憋着：模型若只说「写好了」却不调工具，就还不能让它说出去
          const bufferFirst = commandIntent && round === 0 && !nudged;
          const turn = await upstreamChatStream(messages, tools, (text) => {
            if (bufferFirst) buffered += text;
            else {
              roundEmitted = true;
              sendText(text);
            }
          });
          if (!turn.ok) {
            console.error('DeepSeek error:', turn.status, turn.detail.slice(0, 300));
            send({ __error: locale === 'zh' ? '我这个「我」暂时断线了，稍后再试试。' : 'Connection lost. Please try again.' });
            break;
          }
          // 上游给了真实用量就按真实用量折算；没给至少把输出文字算上，别白嫖
          const used = turn.usage.prompt + turn.usage.completion;
          await chargeTokens(ip, used > 0 ? billableTokens(turn.usage.prompt, turn.usage.completion) : estimateTokens(turn.content));

          if (turn.toolCalls.length && round < MAX_TOOL_ROUNDS) {
            // 工具真的调用了，之前缓冲的开场白可以放出来
            if (buffered) { sendText(buffered); roundEmitted = true; }
            round += 1;
            messages.push({ role: 'assistant', content: turn.content, tool_calls: turn.toolCalls });
            let brokenPcCall = false;
            for (const call of turn.toolCalls) {
              const blocked = persona === 'robot'
                ? (pcBlockedReason(call.function.name, call.function.arguments, roomContext, locale)
                  ?? sceneBlockedReason(call.function.name, call.function.arguments, roomContext, locale))
                : null;
              const result = blocked ?? executeTool(call.function.name, call.function.arguments, locale);
              messages.push({ role: 'tool', content: result, tool_call_id: call.id });
              // 执行不了的指令就别再推给前端，免得场景里再弹一次同样的提示
              if (persona === 'robot' && !blocked) {
                const command = roomCommandFor(call.function.name, call.function.arguments);
                if (command) {
                  roomCommands.push(command);
                  send({ __roomCommand: command });
                } else if (call.function.name.startsWith('pc_') || call.function.name === 'room_code') {
                  // 参数被截断或格式不对：这一条指令根本没执行，不能让模型接着说「写好了」
                  brokenPcCall = true;
                  console.error('[api/me] invalid command arguments:', call.function.name, call.function.arguments.slice(0, 200));
                }
              }
            }
            if (brokenPcCall && round < MAX_TOOL_ROUNDS) {
              messages.push({
                role: 'system',
                content: locale === 'zh'
                  ? '上一条电脑指令的参数不完整，什么都没发生。把内容写短一点，或者分成几次工具调用，再真正执行一遍。'
                  : 'The last computer command had incomplete arguments, so nothing happened. Make it shorter or split it into several tool calls, then actually execute it.',
              });
            }
            continue;
          }

          // 说了「写好了/关了」却没调工具：把这次回答吞掉，打回重做一次
          if (bufferFirst && !turn.toolCalls.length && !nudged && claimsDone(turn.content, locale)) {
            nudged = true;
            round += 1;
            messages.push({ role: 'assistant', content: turn.content });
            messages.push({
              role: 'system',
              content: locale === 'zh'
                ? '你刚才说已经做了什么，但一个工具都没调用，所以什么都没发生。现在立刻调用对应的工具真正去做，然后再说一句结果。'
                : 'You said something was done, but you called no tool, so nothing happened. Call the right tool now, then report the result.',
            });
            continue;
          }

          if (buffered) { sendText(buffered); roundEmitted = true; }

          // 工具已经动手但模型没说话，给一句最短的交代，别留空气泡
          if (!roundEmitted && roomCommands.length) {
            sendText(locale === 'zh' ? '好了。' : 'Done.');
          } else if (!roundEmitted && !roomCommands.length) {
            send({ __error: locale === 'zh' ? '我这个「我」暂时走神了，再问一次？' : 'It said nothing. Please try again.' });
          }
          break;
        }
      } catch (error) {
        console.error('Chat proxy failed:', error);
        send({ __error: locale === 'zh' ? '网络异常，稍后再试。' : 'Network error. Please try again.' });
      } finally {
        if (!closed) {
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
          closed = true;
        }
        await releaseSlotOnce();
      }
    },
    async cancel() {
      closed = true;
      await releaseSlotOnce();
    },
  });

  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' },
  });
}