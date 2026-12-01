/**
 * 电脑上能写的文件清单。
 *
 * P-9 写程序和用户自己在 VS Code 里新建文件，都走这一份白名单：
 * 写进去的东西必须是编辑器里真能打开的，别让模型造一个界面上根本不存在的路径。
 */

export type ProgramFileDef = {
  /** 编辑器内部 id */
  id: string;
  /** 侧栏和标签上显示的文件名 */
  name: string;
  /** 文件图标上的短标签 */
  badge: string;
  /** 状态栏语言 */
  lang: string;
  /** preview=浏览器预览；script=在这台机器上真跑；source=只能保存，没装运行时 */
  run: 'preview' | 'script' | 'source';
  /** preview 的具体渲染方式；script 里的 ts 会先转译成 js */
  view?: 'html' | 'css' | 'json' | 'md';
  /** 首次打开时的内容 */
  initial: string;
};

export const PROGRAM_FILES = {
  'index.html': {
    id: 'html', name: 'index.html', badge: '◇', lang: 'HTML', run: 'preview', view: 'html',
    initial: '<!doctype html>\n<html><body><p>3088</p></body></html>',
  },
  'robot.js': {
    id: 'robot', name: 'robot.js', badge: 'JS', lang: 'JavaScript', run: 'script',
    initial: "log('P-9 ready');",
  },
  'app.js': {
    id: 'app', name: 'app.js', badge: 'JS', lang: 'JavaScript', run: 'script',
    initial: "log('hello from 3088');",
  },
  'main.py': {
    id: 'py', name: 'main.py', badge: 'PY', lang: 'Python', run: 'source',
    initial: 'print("hello from 3088")',
  },
  'main.ts': {
    id: 'ts', name: 'main.ts', badge: 'TS', lang: 'TypeScript', run: 'script',
    initial: "const message: string = 'hello from 3088';\nlog(message);",
  },
  'main.c': {
    id: 'c', name: 'main.c', badge: 'C', lang: 'C', run: 'source',
    initial: '#include <stdio.h>\n\nint main(void) {\n  puts("hello from 3088");\n  return 0;\n}',
  },
  'main.cpp': {
    id: 'cpp', name: 'main.cpp', badge: 'C++', lang: 'C++', run: 'source',
    initial: '#include <iostream>\n\nint main() {\n  std::cout << "hello from 3088" << std::endl;\n  return 0;\n}',
  },
  'Main.java': {
    id: 'java', name: 'Main.java', badge: 'J', lang: 'Java', run: 'source',
    initial: 'public class Main {\n  public static void main(String[] args) {\n    System.out.println("hello from 3088");\n  }\n}',
  },
  'main.go': {
    id: 'go', name: 'main.go', badge: 'GO', lang: 'Go', run: 'source',
    initial: 'package main\n\nimport "fmt"\n\nfunc main() {\n  fmt.Println("hello from 3088")\n}',
  },
  'main.rs': {
    id: 'rs', name: 'main.rs', badge: 'RS', lang: 'Rust', run: 'source',
    initial: 'fn main() {\n    println!("hello from 3088");\n}',
  },
  'style.css': {
    id: 'css', name: 'style.css', badge: '#', lang: 'CSS', run: 'preview', view: 'css',
    initial: 'body {\n  background: #0b1a2b;\n  color: #f3f6f8;\n}',
  },
  'data.json': {
    id: 'json', name: 'data.json', badge: '{}', lang: 'JSON', run: 'preview', view: 'json',
    initial: '{\n  "sector": "3088",\n  "unit": "P-9"\n}',
  },
  'notes.md': {
    id: 'md', name: 'notes.md', badge: 'M↓', lang: 'Markdown', run: 'preview', view: 'md',
    initial: '# 3088\n\n留给下一个人的笔记。',
  },
  'run.ps1': {
    id: 'ps1', name: 'run.ps1', badge: 'PS', lang: 'PowerShell', run: 'source',
    initial: 'Write-Output "hello from 3088"',
  },
  'run.sh': {
    id: 'sh', name: 'run.sh', badge: 'SH', lang: 'Shell', run: 'source',
    initial: '#!/bin/sh\necho "hello from 3088"',
  },
} satisfies Record<string, ProgramFileDef>;

export type ProgramFileName = keyof typeof PROGRAM_FILES;
export type ProgramFileId = (typeof PROGRAM_FILES)[ProgramFileName]['id'];

export const PROGRAM_FILE_NAMES = Object.keys(PROGRAM_FILES) as ProgramFileName[];

/** 单次工具调用能写下的最大代码长度；再长就让模型分多次写 */
export const MAX_PROGRAM_CODE_CHARS = 16000;

export const FILE_BY_ID = Object.fromEntries(
  PROGRAM_FILE_NAMES.map((name) => [PROGRAM_FILES[name].id, { ...PROGRAM_FILES[name], name }]),
) as Record<ProgramFileId, ProgramFileDef & { name: ProgramFileName }>;

export const FILE_BY_NAME = Object.fromEntries(
  PROGRAM_FILE_NAMES.map((name) => [name.toLowerCase(), name]),
) as Record<string, ProgramFileName>;

/** 模型给什么文件名都尽量收敛到白名单；认不出来返回 null，别乱写文件 */
export function normalizeProgramFile(input: unknown): ProgramFileName | null {
  const raw = String(input ?? '').trim().replace(/^\.\//, '').split(/[\\/]/).pop()?.toLowerCase() ?? '';
  if (!raw) return null;
  const exact = FILE_BY_NAME[raw];
  if (exact) return exact;
  if (raw.includes('robot') && raw.endsWith('.js')) return 'robot.js';
  if (raw.endsWith('.html') || raw.endsWith('.htm')) return 'index.html';
  if (raw.endsWith('.tsx') || raw.endsWith('.ts')) return 'main.ts';
  if (raw.endsWith('.jsx') || raw.endsWith('.js')) return 'app.js';
  if (raw.endsWith('.py')) return 'main.py';
  if (raw.endsWith('.cpp') || raw.endsWith('.cc') || raw.endsWith('.cxx')) return 'main.cpp';
  if (raw.endsWith('.c')) return 'main.c';
  if (raw.endsWith('.java')) return 'Main.java';
  if (raw.endsWith('.go')) return 'main.go';
  if (raw.endsWith('.rs')) return 'main.rs';
  if (raw.endsWith('.css')) return 'style.css';
  if (raw.endsWith('.json')) return 'data.json';
  if (raw.endsWith('.md')) return 'notes.md';
  if (raw.endsWith('.ps1')) return 'run.ps1';
  if (raw.endsWith('.sh') || raw.endsWith('.bash')) return 'run.sh';
  return null;
}
