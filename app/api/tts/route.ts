import { NextRequest } from 'next/server';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';

export const runtime = 'nodejs';
export const maxDuration = 30;

type Locale = 'zh' | 'en';
type GoogleCreds = { client_email: string; private_key: string };

let cachedToken: { value: string; expires: number } | null = null;

// 同一句话只合成一次：聊天里重复问候、固定台词都走缓存，省下免费额度
const audioCache = new Map<string, { audio: string; expires: number }>();

function cacheKey(text: string, locale: Locale, voiceId?: string) {
  return `${locale}:${voiceId ?? ''}:${text}`;
}

async function googleCredentials(): Promise<GoogleCreds | null> {
  const inline = process.env.GOOGLE_TTS_CREDENTIALS;
  const path = process.env.GOOGLE_TTS_CREDENTIALS_PATH;
  try {
    const raw = inline || (path ? await fs.readFile(path, 'utf8') : '');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GoogleCreds;
    return parsed.client_email && parsed.private_key ? parsed : null;
  } catch {
    return null;
  }
}

async function googleAccessToken(creds: GoogleCreds): Promise<string> {
  if (cachedToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.value;
  const now = Math.floor(Date.now() / 1000);
  const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: creds.client_email,
    scope: 'https://www.googleapis.com/auth/cloud-platform',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  const signature = signer.sign(creds.private_key).toString('base64url');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
  });
  if (!response.ok) throw new Error(`google oauth ${response.status}`);
  const data = (await response.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: data.access_token, expires: Date.now() + data.expires_in * 1000 };
  return data.access_token;
}

async function viaGoogle(text: string, locale: Locale, _voiceId?: string): Promise<string | null> {
  const creds = await googleCredentials();
  if (!creds) return null;
  const token = await googleAccessToken(creds);
  const project = process.env.GOOGLE_TTS_PROJECT;
  const response = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Authorization: `Bearer ${token}`,
      ...(project ? { 'x-goog-user-project': project } : {}),
    },
    body: JSON.stringify({
      input: { text },
      voice: {
        languageCode: locale === 'en' ? 'en-US' : 'zh-CN',
        name: locale === 'en' ? 'en-US-Wavenet-D' : 'zh-CN-Wavenet-A',
        ssmlGender: locale === 'en' ? 'MALE' : 'FEMALE',
      },
      audioConfig: { audioEncoding: 'MP3', speakingRate: 0.96, pitch: -0.8 },
    }),
  });
  if (!response.ok) throw new Error(`google tts ${response.status}`);
  const data = (await response.json()) as { audioContent?: string };
  return data.audioContent ?? null;
}

/**
 * FreeTTS：免费 key、无需绑卡，底层走 Azure Neural 声音。
 * 两步：POST /tts 拿 file_id，再 GET /audio/{file_id} 取 MP3。
 */
async function viaFreeTTS(text: string, locale: Locale, _voiceId?: string): Promise<string | null> {
  const key = process.env.FREETTS_API_KEY;
  if (!key) return null;
  const voice = process.env.FREETTS_VOICE || (locale === 'en' ? 'en-US-JennyNeural' : 'zh-CN-XiaoxiaoNeural');
  const response = await fetch('https://freetts.org/api/v1/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': key },
    body: JSON.stringify({ text, voice, rate: '-4%', pitch: '-2Hz', output_format: 'mp3' }),
  });
  if (!response.ok) throw new Error(`freetts tts ${response.status}`);
  const data = (await response.json()) as { file_id?: string };
  if (!data.file_id) return null;
  const audio = await fetch(`https://freetts.org/api/audio/${data.file_id}`);
  if (!audio.ok) throw new Error(`freetts audio ${audio.status}`);
  return Buffer.from(await audio.arrayBuffer()).toString('base64');
}

/** Inworld TTS：注册即送每月 70 分钟，无需绑卡；音色不如神经声音，但额度宽松 */
async function viaInworld(text: string, locale: Locale, voiceId?: string): Promise<string | null> {
  // 实际部署里配的是 INWORLD_TTS_KEY（流式接口也用它），别让一次性接口因为变量名不同而永远静音
  const key = process.env.INWORLD_API_KEY || process.env.INWORLD_TTS_KEY;
  if (!key) return null;
  const body = JSON.stringify({
    text,
    // 显式 voice 优先（如收音机固定用 Alex，与 P-9 的 Sarah 分开）；未指定才回落默认
    voiceId: voiceId || process.env.INWORLD_VOICE_ID || 'Sarah',
    modelId: 'inworld-tts-2',
    deliveryMode: 'BALANCED',
    audioConfig: { audioEncoding: 'MP3', sampleRateHertz: 24000 },
  });
  const request = (authorization: string) => fetch('https://api.inworld.ai/tts/v1/voice', {
    method: 'POST',
    headers: { Authorization: authorization, 'Content-Type': 'application/json' },
    body,
  });
  let response = await request(`Basic ${key}`);
  if (response.status === 401) {
    response = await request(`Basic ${Buffer.from(`${key}:`).toString('base64')}`);
  }
  if (!response.ok) throw new Error(`inworld tts ${response.status}`);
  const data = (await response.json()) as { audioContent?: string };
  return data.audioContent ?? null;
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { text?: string; locale?: string; voice?: string };
    const text = String(body.text ?? '').trim().slice(0, 500);
    const locale: Locale = body.locale === 'en' ? 'en' : 'zh';
    // 显式音色（如收音机固定用 Alex）是 Inworld 音色 ID；不传则维持 P-9 的实时音色，两边互不影响
    const voice = typeof body.voice === 'string' ? body.voice.trim().slice(0, 64) : '';
    if (!text) return Response.json({ error: 'empty text' }, { status: 400 });

    const key = cacheKey(text, locale, voice || undefined);
    const cached = audioCache.get(key);
    if (cached && cached.expires > Date.now()) return Response.json({ audio: cached.audio });

    // 只用免费/无需绑卡的来源：FreeTTS 神经声音 → Inworld 额度兜底 → Google（仅当用户自己开了 billing）
    // 指定 voice 时只走 Inworld，避免别的来源忽略音色参数、把收音机的 Alex 顶掉
    let audio: string | null = null;
    for (const [name, fn] of [
      ['FreeTTS', viaFreeTTS],
      ['Inworld', viaInworld],
      ['Google', viaGoogle],
    ] as const) {
      if (voice && name !== 'Inworld') continue;
      try {
        audio = await fn(text, locale, voice || undefined);
        if (audio) break;
      } catch (error) {
        console.error(`${name} TTS failed:`, error);
      }
    }
    if (!audio) return Response.json({ error: 'TTS_NOT_CONFIGURED' }, { status: 503 });
    audioCache.set(key, { audio, expires: Date.now() + 60 * 60 * 1000 });
    if (audioCache.size > 300) {
      const oldest = audioCache.keys().next().value;
      if (oldest) audioCache.delete(oldest);
    }
    return Response.json({ audio });
  } catch {
    return Response.json({ error: 'bad request' }, { status: 400 });
  }
}
