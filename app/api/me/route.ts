import { NextRequest } from 'next/server';
import { executeTool, getRobotSystemPrompt, getSystemPrompt, roomToolDefinitions, toolDefinitions, type ChatMessage, type RoomContext, type ToolDefinition } from '@/lib/ai';
import { MESSAGE_TOKEN_BUDGET, RECENT_TOKEN_BUDGET, SUMMARY_TOKEN_BUDGET, estimateTokens, keepRecentByTokens, truncateByTokens } from '@/lib/token-budget';

export const runtime = 'nodejs';
export const maxDuration = 60;

const DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions';
const MODEL = 'deepseek-chat';
/** 防止模型无限连环调工具 */
const MAX_TOOL_ROUNDS = 3;
/** 上游单次请求的上限：超时就当失败，别让整个请求悬着 */
const UPSTREAM_TIMEOUT_MS = 45_000;

/** 限流：IP 维度，每分钟 6 次、每天 60 次 */
const rateBuckets = new Map<string, { minute: number; minuteCount: number; day: number; dayCount: number }>();
const MINUTE_LIMIT = 6;
const DAY_LIMIT = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const minute = Math.floor(now / 60_000);
  const day = Math.floor(now / DAY_MS);
  const bucket = rateBuckets.get(ip);

  if (!bucket || bucket.minute !== minute || bucket.day !== day) {
    const carryDayCount = bucket?.day === day ? bucket.dayCount : 0;
    rateBuckets.set(ip, { minute, minuteCount: 1, day, dayCount: carryDayCount + 1 });
    if (rateBuckets.size > 1000) {
      rateBuckets.forEach((value, key) => {
        if (value.minute < minute - 2 && value.day < day) rateBuckets.delete(key);
      });
    }
    return rateBuckets.get(ip)!.dayCount > DAY_LIMIT;
  }

  bucket.minuteCount += 1;
  bucket.dayCount += 1;
  return bucket.minuteCount > MINUTE_LIMIT || bucket.dayCount > DAY_LIMIT;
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
  return {
    day: typeof data.day === 'string' ? data.day.slice(0, 32) : undefined,
    power: clamp(num('power', 0), 0, 100),
    water: clamp(num('water', 0), 0, 999),
    food: clamp(num('food', 0), 0, 999),
    boatVisits: clamp(Math.floor(num('boatVisits', 0)), 0, 9999),
    shared: clamp(Math.floor(num('shared', 0)), 0, 9999),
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
  return JSON.stringify({ model: MODEL, messages, stream, temperature: 0.85, max_tokens: 1200, ...(tools.length ? { tools } : {}) });
}

async function upstreamChat(messages: ChatMessage[], stream: boolean, tools: ToolDefinition[] = toolDefinitions) {
  return fetch(DEEPSEEK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}` },
    body: deepseekBody(messages, stream, tools),
    // 上游偶尔会挂住不返回；不给上限的话整个请求会被平台掐掉，前端只看到「请求失败」
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
}

/**
 * 上游偶尔抖一下（连接被重置、5xx）。重试一次就能救回大部分，
 * 重试还不行才把错误抛给前端。
 */
async function upstreamChatRetry(messages: ChatMessage[], stream: boolean, tools: ToolDefinition[] = toolDefinitions) {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await upstreamChat(messages, stream, tools);
      if (response.ok || response.status < 500) return response;
      lastError = new Error(`upstream ${response.status}`);
      // 5xx 才重试；4xx 是我们自己的问题，重试没意义
      await response.body?.cancel().catch(() => undefined);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('upstream failed');
}

/** 把模型工具调用翻译成前端房间指令，随回答流一起下发 */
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

    case 'pc_open_app': {
      const app = str('app');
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
    case 'pc_write_program': {
      const code = typeof args.code === 'string' ? args.code : '';
      if (!code.trim()) return null;
      const file = args.file === 'robot.js' ? 'robot.js' : 'index.html';
      return { type: 'pc.write', file, code, run: args.run !== false };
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

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anonymous';
  if (rateLimited(ip)) {
    return Response.json({ error: '今天聊得够多啦，让我歇会儿——明天再来找我。' }, { status: 429 });
  }

  let body: { messages?: unknown; summary?: unknown; locale?: unknown; persona?: unknown; room?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: '请求格式错误' }, { status: 400 });
  }

  const history = sanitizeMessages(body.messages);
  if (history.length === 0 || history[history.length - 1].role !== 'user') {
    return Response.json({ error: '缺少有效的对话内容' }, { status: 400 });
  }

  const totalTokens = history.reduce((sum, msg) => sum + estimateTokens(msg.content), 0);
  if (totalTokens > RECENT_TOKEN_BUDGET * 2) {
    return Response.json({ error: '这次对话太长了，开个新对话继续聊吧。' }, { status: 413 });
  }

  const locale = body.locale === 'en' ? 'en' : 'zh';
  const persona = body.persona === 'robot' ? 'robot' : 'owner';
  const roomContext = persona === 'robot' ? sanitizeRoomContext(body.room) : undefined;
  const systemPrompt = persona === 'robot' ? getRobotSystemPrompt(locale, roomContext) : getSystemPrompt(locale);
  const compactSummary = typeof body.summary === 'string' ? truncateByTokens(body.summary, SUMMARY_TOKEN_BUDGET) : '';
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    ...(compactSummary ? [{ role: 'system' as const, content: `此前对话摘要（只作为上下文，不要复述）：${compactSummary}` }] : []),
    ...history,
  ];

  const tools = persona === 'robot' ? roomToolDefinitions : toolDefinitions;
  const roomCommands: Record<string, unknown>[] = [];

  try {
    // 第一轮：非流式，判断是否需要工具调用
    let round = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const response = await upstreamChatRetry(messages, false, tools);
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        console.error('DeepSeek error:', response.status, detail.slice(0, 300));
        return Response.json({ error: '我这个「我」暂时断线了，稍后再试试。' }, { status: 502 });
      }
      const completion = await response.json();
      const choice = completion.choices?.[0]?.message;
      const toolCalls = choice?.tool_calls as ChatMessage['tool_calls'] | undefined;

      if (!toolCalls?.length || round >= MAX_TOOL_ROUNDS) {
        // 不需要工具：把模型答案直接推给流式阶段重放，保证前端拿到统一的流式体验
        if (choice?.content) {
          const replay = await upstreamChatRetry(messages, true, tools);
          if (replay.ok && replay.body) {
            // P-9 的工具调用先转成房间指令，混在 SSE 里前端收到后立刻执行
            const encoder = new TextEncoder();
            const upstream = replay.body;
            const merged = new ReadableStream<Uint8Array>({
              async start(controller) {
                for (const command of roomCommands) {
                  controller.enqueue(encoder.encode(`data: ${JSON.stringify({ __roomCommand: command })}\n\n`));
                }
                const reader = upstream.getReader();
                try {
                  while (true) {
                    const chunk = await reader.read();
                    if (chunk.done) break;
                    controller.enqueue(chunk.value);
                  }
                } finally {
                  reader.releaseLock();
                  controller.close();
                }
              },
              cancel(reason) {
                void upstream.cancel(reason).catch(() => undefined);
              },
            });
            return new Response(merged, {
              headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' },
            });
          }
        }
        return Response.json({ error: '我这个「我」暂时走神了，再问一次？' }, { status: 502 });
      }

      // 需要工具：执行并把结果拼回对话，进入下一轮
      round += 1;
      messages.push({ role: 'assistant', content: choice?.content ?? '', tool_calls: toolCalls });
      for (const call of toolCalls) {
        const result = executeTool(call.function.name, call.function.arguments, locale);
        messages.push({ role: 'tool', content: result, tool_call_id: call.id });
        if (persona === 'robot') {
          const command = roomCommandFor(call.function.name, call.function.arguments);
          if (command) roomCommands.push(command);
        }
      }
    }
  } catch (error) {
    console.error('Chat proxy failed:', error);
    return Response.json({ error: '网络异常，稍后再试。' }, { status: 502 });
  }
}