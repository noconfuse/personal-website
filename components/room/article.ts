/**
 * 把 mdx 正文压成房间面板里能读的几段：标题、段落、引用、列表、图片、表格和代码块。
 * 只做够用的清理，不引入 Markdown 渲染器。
 */
export type ArticleBlock =
  | { kind: 'h' | 'p' | 'quote' | 'li' | 'code'; text: string }
  | { kind: 'img'; text: string; src: string }
  | { kind: 'table'; rows: string[][] };

function clean(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`{1,3}/g, '')
    .replace(/\*\*/g, '')
    .replace(/<(?!https?:\/\/)[^>]+>/g, '')
    .trim();
}

function isTableDivider(cells: string[]): boolean {
  return cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

function tableRow(line: string): string[] {
  return line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => clean(cell));
}

export function parseArticle(source: string): ArticleBlock[] {
  const blocks: ArticleBlock[] = [];
  const lines = source.split('\n');
  const paragraph: string[] = [];
  const code: string[] = [];
  let fenced = false;

  const flush = () => {
    if (paragraph.length === 0) return;
    const text = clean(paragraph.join(' '));
    paragraph.length = 0;
    if (text) blocks.push({ kind: 'p', text });
  };

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const line = raw.trim();

    if (line.indexOf('```') === 0) {
      flush();
      if (fenced) {
        blocks.push({ kind: 'code', text: code.join('\n') });
        code.length = 0;
      }
      fenced = !fenced;
      continue;
    }
    if (fenced) {
      code.push(raw);
      continue;
    }
    if (!line || line === '---') {
      flush();
      continue;
    }

    const image = line.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (image) {
      flush();
      blocks.push({ kind: 'img', text: image[1], src: image[2] });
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

    if (line.startsWith('|')) {
      flush();
      const rows: string[][] = [];
      let j = i;
      while (j < lines.length && lines[j].trim().startsWith('|')) {
        const cells = tableRow(lines[j].trim());
        if (!isTableDivider(cells)) rows.push(cells);
        j += 1;
      }
      if (rows.length) blocks.push({ kind: 'table', rows });
      i = j - 1;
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
