/**
 * 房间电脑里能打开的 Toolkit 工具清单。
 *
 * 路径与 toolkit.deerblock.cn 的真实路由保持一致；这里只做「打开」，
 * 文件的实际处理仍然留在工具站的浏览器里，不经过这间屋子。
 */

export const TOOLKIT_BASE_URL = 'https://toolkit.deerblock.cn';

export type ToolkitEntry = {
  /** P-9 传进来的短名 */
  id: string;
  name: string;
  nameEn: string;
  /** 工具站内部路径 */
  href: string;
};

export const TOOLKIT_INDEX: ToolkitEntry = {
  id: 'index',
  name: '工具索引',
  nameEn: 'Tool index',
  href: '/tools',
};

export const TOOLKIT_TOOLS: ToolkitEntry[] = [
  { id: 'combine', name: '图片合成器', nameEn: 'Image combiner', href: '/tools/image/combine' },
  { id: 'pdf-stamp', name: 'PDF 贴图', nameEn: 'PDF stamp', href: '/tools/document/pdf-stamp' },
  { id: 'compress', name: '图片压缩', nameEn: 'Image compressor', href: '/tools/image/compress' },
  { id: 'dedupe', name: '图片去重', nameEn: 'Image deduplicator', href: '/tools/image/dedupe' },
  { id: 'crop', name: '图片裁剪', nameEn: 'Image cropper', href: '/tools/image/crop' },
  { id: 'resize', name: '图片调整大小', nameEn: 'Image resizer', href: '/tools/image/resize' },
  { id: 'convert', name: '图片格式转换', nameEn: 'Image converter', href: '/tools/image/convert' },
  { id: 'qrcode', name: '二维码生成', nameEn: 'QR code generator', href: '/tools/qrcode/generator' },
  { id: 'pdf-image-convert', name: '图片 ↔ PDF', nameEn: 'Image / PDF converter', href: '/tools/document/pdf-image-convert' },
  { id: 'pdf-merge', name: 'PDF 合并拆分', nameEn: 'PDF merge & split', href: '/tools/document/pdf-merge' },
  { id: 'watermark', name: '图片加水印', nameEn: 'Image watermark', href: '/tools/image/watermark' },
  { id: 'remove-watermark', name: '图片去水印', nameEn: 'Watermark remover', href: '/tools/image/remove-watermark' },
  { id: 'signature', name: '电子签名', nameEn: 'E-signature', href: '/tools/image/signature' },
  { id: 'background-replace', name: '图片去背景', nameEn: 'Background remover', href: '/tools/image/background-replace' },
];

const BY_ID = new Map<string, ToolkitEntry>(
  [TOOLKIT_INDEX, ...TOOLKIT_TOOLS].map((entry) => [entry.id, entry]),
);

/** 模型可能传 id，也可能直接传 /tools/... 路径，这里统一收敛 */
export function findToolkitEntry(input: unknown): ToolkitEntry | null {
  const raw = String(input ?? '').trim().toLowerCase();
  if (!raw) return null;
  const direct = BY_ID.get(raw);
  if (direct) return direct;
  const last = raw.split('/').filter(Boolean).pop() ?? '';
  if (last === 'generator' && raw.includes('qrcode')) return BY_ID.get('qrcode') ?? null;
  return BY_ID.get(last) ?? null;
}

export function toolkitUrl(entry: ToolkitEntry): string {
  return `${TOOLKIT_BASE_URL}${entry.href}`;
}

export function toolkitLabel(entry: ToolkitEntry, locale: 'zh' | 'en'): string {
  return locale === 'en' ? entry.nameEn : entry.name;
}
