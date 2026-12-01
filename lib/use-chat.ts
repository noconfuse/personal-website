'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getRoomContext } from '@/components/room/room-state';
import { RECENT_TOKEN_BUDGET, SUMMARY_TOKEN_BUDGET, keepRecentByTokens, truncateByTokens } from '@/lib/token-budget';

export type ChatMessage = { role: 'user' | 'assistant'; content: string };

export type ChatOptions = {
  persona?: 'owner' | 'robot';
  locale?: 'zh' | 'en';
  onComplete?: (text: string) => void;
  /** 流式输出里凑够一句就回调，用于边打字边说话 */
  onSentence?: (text: string) => void;
};

/** 从增量缓冲里取出完整句子；逗号只在句子过长时才切，避免碎读 */
function takeSentences(buffer: string): { spoken: string[]; rest: string } {
  const spoken: string[] = [];
  let rest = buffer;
  const boundary = /[。！？!?；;\n]/;
  while (true) {
    const match = boundary.exec(rest);
    if (!match) break;
    const piece = rest.slice(0, match.index + 1).trim();
    rest = rest.slice(match.index + 1);
    if (piece) spoken.push(piece);
  }
  if (rest.length >= 28) {
    const comma = Math.max(rest.lastIndexOf('，'), rest.lastIndexOf(','));
    if (comma >= 18) {
      const piece = rest.slice(0, comma + 1).trim();
      if (piece) spoken.push(piece);
      rest = rest.slice(comma + 1);
    }
  }
  return { spoken, rest };
}

function cleanSentence(text: string): string {
  return text.replace(/^[`*_#>\s]+/, '').replace(/[`*_]+$/, '').trim();
}

/** 按 token 预算保留最近消息，更早的对话压成滚动摘要 */
function compactHistory(history: ChatMessage[], previous: string): { messages: ChatMessage[]; summary: string } {
  const { recent, older } = keepRecentByTokens(history, RECENT_TOKEN_BUDGET, 2);
  if (older.length === 0) return { messages: history, summary: previous };
  const lines = older.map((message) => {
    const speaker = message.role === 'user' ? '玩家' : 'P-9';
    const content = truncateByTokens(message.content.replace(/\s+/g, ' '), 160);
    return `${speaker}：${content}`;
  });
  const merged = [previous, ...lines].filter(Boolean).join('\n');
  return { messages: recent, summary: truncateByTokens(merged, SUMMARY_TOKEN_BUDGET) };
}

export function useChat(initialGreeting: string, options: ChatOptions = {}) {
  const [messages, setMessages] = useState<ChatMessage[]>([{ role: 'assistant', content: initialGreeting }]);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const summaryRef = useRef('');
  const persona = options.persona ?? 'owner';
  const locale = options.locale ?? 'zh';
  const storageKey = persona === 'robot' ? `p9-chat:${locale}` : null;

  useEffect(() => () => abortRef.current?.abort(), []);

  // P-9 是屋里的常驻陪护机：对话留在本机，重开面板或刷新后还能接着聊。
  useEffect(() => {
    if (!storageKey) return;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return;
      const saved = JSON.parse(raw) as { messages?: ChatMessage[]; summary?: string };
      if (saved.messages?.length) {
        // 旧版本把「刚才走神了」当成回答存了下来，读档时丢掉，别让它一直挂在对话里
        const cleaned = saved.messages.filter((message) => {
          if (message.role !== 'assistant') return true;
          const text = message.content.trim();
          return Boolean(text) && !text.startsWith('（刚才走神了') && !text.startsWith('(It said nothing');
        });
        setMessages(cleaned);
        summaryRef.current = saved.summary ?? '';
      }
    } catch {
      // 坏掉的本地记录直接忽略，按新对话开始
    }
  }, [storageKey]);

  // 流式过程中也要落盘：以前 streaming 时整个跳过，聊到一半关掉面板会丢掉刚发出去的这句。
  // 末尾那条空气泡只是「正在打字」的占位，存下来会变成一句没头没尾的空话，存之前去掉。
  useEffect(() => {
    if (!storageKey) return;
    const last = messages[messages.length - 1];
    const savedMessages = last?.role === 'assistant' && !last.content ? messages.slice(0, -1) : messages;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({ messages: savedMessages, summary: summaryRef.current }));
    } catch {
      // 隐私模式下写不进去也不影响对话
    }
  }, [messages, streaming, storageKey]);

  const send = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || streaming) return;

      const history = [...messages, { role: 'user' as const, content: trimmed }];
      const previousSummary = summaryRef.current;
      const compacted = compactHistory(history, previousSummary);
      // 摘要只在整轮回答成功后才提交。以前失败也推进，502 一次就把被压掉的旧话永久丢了。
      setMessages([...history, { role: 'assistant' as const, content: '' }]);
      setStreaming(true);
      setError('');

      const controller = new AbortController();
      abortRef.current = controller;
      let full = '';
      let streamError = '';

      try {
        const response = await fetch('/api/me', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: compacted.messages,
            summary: compacted.summary || undefined,
            persona: options.persona ?? 'owner',
            locale: options.locale ?? 'zh',
            // P-9 的回答要基于屋里当前的电、水、粮和船日志，而不是写死设定
            room: options.persona === 'robot' ? getRoomContext(options.locale ?? 'zh') : undefined,
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          const data = await response.json().catch(() => ({ error: '' }));
          throw new Error(data.error || `请求失败（${response.status}）`);
        }

        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let done = false;
        let pendingSpeech = '';

        while (!done) {
          const { value, done: finished } = await reader.read();
          if (finished) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            const trimmedLine = line.trim();
            if (!trimmedLine.startsWith('data:')) continue;
            const payload = trimmedLine.slice(5).trim();
            if (payload === '[DONE]') {
              done = true;
              break;
            }
            try {
              const json = JSON.parse(payload);
              // 流已经开了，HTTP 状态码改不了；服务端用 __error 报失败
              if (typeof json.__error === 'string') {
                streamError = json.__error;
                done = true;
                break;
              }
              // P-9 的工具调用：先驱动房间，不进入文字气泡
              if (json.__roomCommand) {
                window.dispatchEvent(new CustomEvent('room:command', { detail: json.__roomCommand }));
                continue;
              }
              const delta = json.choices?.[0]?.delta?.content;
              if (typeof delta === 'string' && delta) {
                full += delta;
                if (options.onSentence) {
                  pendingSpeech += delta;
                  const { spoken, rest } = takeSentences(pendingSpeech);
                  pendingSpeech = rest;
                  for (const sentence of spoken) {
                    const value = cleanSentence(sentence);
                    if (value.length >= 2) options.onSentence(value);
                  }
                }
                setMessages((current) => {
                  const next = current.slice();
                  const last = next[next.length - 1];
                  if (last?.role === 'assistant') {
                    next[next.length - 1] = { ...last, content: last.content + delta };
                  }
                  return next;
                });
              }
            } catch {
              // 忽略不完整的数据块
            }
          }
        }
        if (streamError) throw new Error(streamError);
        if (options.onSentence && pendingSpeech.trim()) {
          const value = cleanSentence(pendingSpeech);
          if (value.length >= 2) options.onSentence(value);
        }
        if (full.trim()) options.onComplete?.(full.trim());
        else {
          // 流里一个字都没有：别在气泡里留一片空白，看起来像坏了
          const empty = locale === 'en' ? '(It said nothing.)' : '（它没出声。）';
          setMessages((current) => {
            const next = current.slice();
            const last = next[next.length - 1];
            if (last?.role === 'assistant' && !last.content) {
              next[next.length - 1] = { ...last, content: empty };
            }
            return next;
          });
        }
        // 回答真的走完了才提交摘要；失败时旧消息还在，重发能接上
        summaryRef.current = compacted.summary;
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          const message = err instanceof Error ? err.message : '出错了';
          summaryRef.current = previousSummary;
          // 错误不混进对话历史，否则下一次会把「刚才走神了」当成 P-9 说过的话接着聊
          if (!full.trim()) setMessages(history);
          setError(message);
        }
      } finally {
        setStreaming(false);
        abortRef.current = null;
      }
    },
    [messages, streaming, options.persona, options.locale, options.onComplete, options.onSentence],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);
  const clearError = useCallback(() => setError(''), []);
  const reset = useCallback(() => {
    abortRef.current?.abort();
    summaryRef.current = '';
    if (storageKey) {
      try { window.localStorage.removeItem(storageKey); } catch { /* ignore */ }
    }
    setMessages([{ role: 'assistant', content: initialGreeting }]);
    setStreaming(false);
    setError('');
  }, [initialGreeting, storageKey]);

  return { messages, streaming, error, send, stop, reset, clearError };
}