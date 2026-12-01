import { NextRequest } from 'next/server';

export const runtime = 'nodejs';
export const maxDuration = 30;

/**
 * 低延迟 TTS：Inworld TTS-2 Flash 的 HTTP 流式接口。
 * 不再走 Realtime 会话里的 LLM 复述，首音频从 ~2s 降到 ~0.8s。
 * 请求 { text, locale } → NDJSON：{"audio":"<base64 mp3>"} ... {"done":true}
 */
export async function POST(request: NextRequest) {
  let body: { text?: string; locale?: string };
  try {
    body = (await request.json()) as { text?: string; locale?: string };
  } catch {
    return Response.json({ error: 'bad request' }, { status: 400 });
  }
  const text = String(body.text ?? '').trim().slice(0, 500);
  const key = process.env.INWORLD_TTS_KEY;
  if (!text) return Response.json({ error: 'empty text' }, { status: 400 });
  if (!key) return Response.json({ error: 'TTS_STREAM_NOT_CONFIGURED' }, { status: 503 });

  const voice = process.env.INWORLD_TTS_VOICE || 'Sarah';
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const emit = (value: object) => {
        if (!closed) controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
      };
      const finish = () => {
        if (closed) return;
        closed = true;
        try { controller.close(); } catch { /* 客户端已断开 */ }
      };

      try {
        const upstream = await fetch('https://api.inworld.ai/tts/v1/voice:stream', {
          method: 'POST',
          headers: { Authorization: `Basic ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text,
            voice_id: voice,
            model_id: 'inworld-tts-2-flash',
            audio_config: { audio_encoding: 'MP3', sample_rate_hertz: 24000 },
          }),
          signal: request.signal,
        });
        if (!upstream.ok || !upstream.body) {
          emit({ error: `inworld tts ${upstream.status}` });
          finish();
          return;
        }
        const reader = upstream.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.trim()) continue;
            try {
              const data = JSON.parse(line) as { result?: { audioContent?: string }; error?: { message?: string } };
              if (data.result?.audioContent) emit({ audio: data.result.audioContent });
              else if (data.error) emit({ error: data.error.message ?? 'Inworld TTS error' });
            } catch {
              // 忽略不完整的行
            }
          }
        }
        emit({ done: true });
      } catch {
        emit({ error: 'Inworld TTS stream failed' });
      } finally {
        finish();
      }
    },
    cancel() {
      // request.signal 会中断上游请求
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
