/**
 * 把 mdx 正文压成房间面板里能读的几段：标题、段落、引用、列表。
 * 只做够用的清理，不引入 Markdown 渲染器。
 */
export type ArticleBlock = { kind: 'h' | 'p' | 'quote' | 'li'; text: string };

function clean(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`{1,3}/g, '')
    .replace(/\*\*/g, '')
    .replace(/<[^>]+>/g, '')
    .trim();
}

export function parseArticle(source: string): ArticleBlock[] {
  const blocks: ArticleBlock[] = [];
  const paragraph: string[] = [];
  let fenced = false;

  const flush = () => {
    if (paragraph.length === 0) return;
    const text = clean(paragraph.join(' '));
    paragraph.length = 0;
    if (text) blocks.push({ kind: 'p', text });
  };

  for (const raw of source.split('\n')) {
    const line = raw.trim();
    if (line.indexOf('```') === 0) {
      fenced = !fenced;
      flush();
      continue;
    }
    if (fenced) continue;
    if (!line || line === '---') {
      flush();
      continue;
    }
    if (line.indexOf('#') === 0) {
      flush();
      const text = clean(line.replace(/^#+\s*/, ''));
      if (text) blocks.push({ kind: 'h', text });
      continue;
    }
    if (line.indexOf('> ') === 0) {
      flush();
      const text = clean(line.slice(2));
      if (text) blocks.push({ kind: 'quote', text });
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      flush();
      const text = clean(line.replace(/^[-*]\s+/, ''));
      if (text) blocks.push({ kind: 'li', text });
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return blocks;
}
