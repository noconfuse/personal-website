/** 上下文长度预算：按估算 token 而不是按消息轮数裁剪。 */

const CJK = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/;

function envNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

/** 中文按 1 token/字估算，其它字符按 0.3 token/字估算 */
export function estimateTokens(text: string): number {
  let tokens = 0;
  for (const char of text) tokens += CJK.test(char) ? 1 : 0.3;
  return Math.ceil(tokens);
}

export function truncateByTokens(text: string, maxTokens: number): string {
  const total = estimateTokens(text);
  if (total <= maxTokens) return text;
  const ratio = maxTokens / total;
  return text.slice(0, Math.max(1, Math.floor(text.length * ratio)));
}

/** 从末尾保留消息，直到接近预算；至少保留 minItems 条 */
export function keepRecentByTokens<T extends { content: string }>(items: T[], maxTokens: number, minItems = 2): { recent: T[]; older: T[] } {
  let used = 0;
  const recent: T[] = [];
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const weight = estimateTokens(items[index].content);
    if (recent.length >= minItems && used + weight > maxTokens) break;
    recent.unshift(items[index]);
    used += weight;
  }
  return { recent, older: items.slice(0, items.length - recent.length) };
}

export const RECENT_TOKEN_BUDGET = envNumber(process.env.NEXT_PUBLIC_CHAT_TOKEN_BUDGET, 200000);
export const SUMMARY_TOKEN_BUDGET = envNumber(process.env.NEXT_PUBLIC_CHAT_SUMMARY_TOKENS, 3000);
export const MESSAGE_TOKEN_BUDGET = 8000;
