/**
 * 第七区终端：一台 3088 年还能开机的旧机器里的虚拟文件系统与命令解析。
 * 纯前端、无网络、无副作用；所有「档案」都是写死的文本。
 */

export type Tone = 'plain' | 'dim' | 'ok' | 'warn' | 'err' | 'accent';
export type OutputLine = { text: string; tone?: Tone };

type FileNode = { type: 'file'; lines: string[] };
type DirNode = { type: 'dir'; children: Record<string, Node> };
export type Node = FileNode | DirNode;

const file = (lines: string[]): FileNode => ({ type: 'file', lines });
const dir = (children: Record<string, Node>): DirNode => ({ type: 'dir', children });

const ROOT: DirNode = dir({
  home: dir({
    luma: dir({
      'README.md': file([
        '第七区 · 室内终端',
        '屋主：鹿码人',
        '状态：密封 / 断电风险',
        '',
        '别喝海水。等船。',
      ]),
      notes: dir({
        '0417.log': file([
          '0417',
          '今天水又涨了两指。',
          'P-9 的右臂在搬铁皮时折了，还能说话。',
          '种子还剩 41 种，番茄的先别动。',
        ]),
        '0503.log': file([
          '0503',
          '广播停了第三天。',
          '把最后一包糖藏在铁架最里面，等生日。',
        ]),
        '0520.log': file([
          '0520',
          '灯还亮着，船来了一次。窗台的划痕又多一道。',
          '如果我不在了，P-9 知道钥匙在哪。',
        ]),
      }),
      'seed-plan.txt': file([
        '番茄 12 / 辣椒 8 / 豆 15 / 叶菜 6',
        '优先保番茄。土不够就换小盆。',
        '水按人头分，不要心软。',
      ]),
      letters: dir({
        'to-p9.txt': file([
          'P-9：',
          '如果灯灭了，别急着修。',
          '先听外面有没有水声。',
          '——鹿码人',
        ]),
      }),
    }),
  }),
  archive: dir({
    'manifest.txt': file([
      '残存作品档案 / 6 项',
      'fatemesh / spaceroam / toolkit / vision-train / kl / pujie',
      '部分条目已损坏。',
    ]),
    works: dir({
      'fatemesh.md': file(['FateMesh — AI 命理智能体平台。', '状态：已归档。']),
      'spaceroam.md': file(['SpaceRoam — 把三维模型变成可走进的链接。', '状态：已归档。']),
      'toolkit.md': file(['Toolkit — 浏览器里即开即用的小工具集。', '状态：已归档。']),
    }),
    photos: dir({
      'sector07.txt': file(['[照片损坏]', '只剩一片灰。']),
    }),
  }),
  system: dir({
    'power.cfg': file([
      'battery.max = 100',
      'low.threshold = 12',
      'critical.threshold = 5',
      'toplight = auto',
    ]),
      'boot.log': file([
        '[3081-04-17] P9-0417 出厂',
        '[3088-05-21] 主电源跌至 6%',
        '[3088-05-26] 顶灯自动熄灭',
        '[3088-05-28] 门锁保持闭合',
      ]),
    p9: dir({
      'core.log': file([
        'caretaker.core v3.1',
        '模式：低功耗待机',
        '语音：仅应答',
        '右臂：离线',
      ]),
      'memory.dat': file([
        '……',
        '0417 主人把糖藏起来了。',
        '……',
        '让一切趋近完美。',
        '……这句不是主人写的。它一直自己在念。我不懂。',
        '别让他知道我听见了。',
      ]),
    }),
  }),
  sealed: dir({
    'README': file([
      '需要授权码。',
      '提示：我的编号，后四位。',
    ]),
    diary: dir({
      '3088-05-29.txt': file([
        '05-29',
        '顶灯灭了，今天没等到船。他们看不见这里。',
        '把最后一段话写在这里，免得忘。',
        '如果你读到了，说明你还愿意翻这台旧机器。',
      ]),
      'last.txt': file([
        '最后一次记录。',
        '海还在涨，上个月又涨了 0.7 米。第七区已经不在任何地图上。',
        '我把灯留着，不是为了照明。',
        '是为了让路过的人知道，这里还有人住过。',
        '——鹿码人',
      ]),
    }),
  }),
});

const HOME = '/home/luma';
export const AUTHORIZATION_CODE = '0417';

/**
 * 这是一台 Windows 11：对外说 C:\Users\luma，内部仍用 POSIX 路径做树寻址。
 * 两个方向各只做一次转换，命令解析和文件内容都别再手写路径。
 */
function normalize(input: string, cwd: string): string {
  let p = input.trim().replace(/\\/g, '/');
  if (!p) return cwd;
  if (p === '~') p = HOME;
  else if (p.startsWith('~/')) p = HOME + p.slice(1);
  else if (/^[a-z]:\/?$/i.test(p)) {
    if (!/^c:/i.test(p)) return '/__no_such_drive__';
    p = '/';
  }
  else if (/^[a-z]:\//i.test(p)) {
    // 这台旧机器只有一个 C 盘
    if (!/^c:/i.test(p)) return '/__no_such_drive__';
    const rest = p.slice(2);
    p = rest.toLowerCase().startsWith('/users')
      ? `/home${rest.slice('/users'.length)}`
      : rest;
  }
  const absolute = p.startsWith('/') ? p : `${cwd}/${p}`;
  const parts: string[] = [];
  for (const seg of absolute.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return `/${parts.join('/')}`;
}

function walk(path: string): Node | null {
  let node: Node = ROOT;
  if (path === '/') return node;
  for (const seg of path.split('/').filter(Boolean)) {
    if (node.type !== 'dir') return null;
    // PowerShell 不区分大小写
    const key: string | undefined = Object.keys(node.children).find((name) => name.toLowerCase() === seg.toLowerCase());
    const next: Node | undefined = key ? node.children[key] : undefined;
    if (!next) return null;
    node = next;
  }
  return node;
}

function locked(path: string, unlocked: boolean): boolean {
  return !unlocked && (path === '/sealed' || path.startsWith('/sealed/'));
}

function displayPath(cwd: string): string {
  const win = cwd.startsWith('/home')
    ? `C:/Users${cwd.slice('/home'.length)}`
    : cwd.startsWith('/') ? `C:${cwd}` : `C:/${cwd}`;
  const path = win.replace(/\//g, '\\');
  return path.length > 3 && path.endsWith('\\') ? path.slice(0, -1) : path;
}

function matches(name: string, pattern: string): boolean {
  if (!pattern.includes('*')) return name.includes(pattern);
  const re = new RegExp(`^${pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
  return re.test(name);
}

function collect(node: Node, base: string, out: string[], unlocked: boolean): void {
  if (node.type !== 'dir') return;
  for (const [name, child] of Object.entries(node.children)) {
    const full = `${base}/${name}`.replace(/\/+/g, '/');
    if (locked(full, unlocked)) continue;
    out.push(full + (child.type === 'dir' ? '/' : ''));
    if (child.type === 'dir') collect(child, full, out, unlocked);
  }
}

export type TerminalRoomInfo = { power: number; boatVisits: number; date: string };

export type TerminalContext = {
  cwd: string;
  unlocked: boolean;
  room?: TerminalRoomInfo;
};

export type CommandResult = {
  lines: OutputLine[];
  cwd?: string;
  unlocked?: boolean;
  clear?: boolean;
};

/** cmdlet 名归到内部命令；别名都是 PowerShell 原生就有的，不是给旧习惯打的补丁 */
const ALIASES: Record<string, string> = {
  '?': 'help', help: 'help', 'get-help': 'help', man: 'help',
  clear: 'clear', cls: 'clear', 'clear-host': 'clear',
  pwd: 'pwd', 'get-location': 'pwd',
  cd: 'cd', chdir: 'cd', 'set-location': 'cd',
  ls: 'ls', dir: 'ls', gci: 'ls', 'get-childitem': 'ls',
  cat: 'cat', type: 'cat', gc: 'cat', 'get-content': 'cat',
  find: 'find', grep: 'grep', sls: 'grep', 'select-string': 'grep',
  tree: 'tree',
  unlock: 'unlock', 'unlock-archive': 'unlock',
  power: 'power', 'get-power': 'power',
  boat: 'boat', 'get-boat': 'boat',
  p9: 'p9', 'get-p9': 'p9',
  date: 'date', 'get-date': 'date',
  whoami: 'whoami',
  uname: 'uname', 'get-host': 'uname',
  history: 'history', 'get-history': 'history',
  echo: 'echo', 'write-output': 'echo',
  run: 'run',
};

const HELP: OutputLine[] = [
  { text: 'Windows PowerShell · 可用 cmdlet（括号里是别名，大小写不敏感）', tone: 'accent' },
  { text: '  Get-Help                                     查看帮助（help / ?）' },
  { text: '  Get-ChildItem [-Path 路径] [-Filter 模式]      列目录（ls / dir）' },
  { text: '  Set-Location <路径>                          切换目录（cd），~ 回主目录' },
  { text: '  Get-Location                                 当前路径（pwd）' },
  { text: '  Get-Content <文件>                           读取文件（cat / type）' },
  { text: '  Get-ChildItem -Recurse -Filter <模式>         按名字找文件' },
  { text: '  Select-String -Pattern <词> [-Path 路径]      全文搜索（sls）' },
  { text: '  tree [路径]                                  目录树' },
  { text: '  Unlock-Archive -Code <授权码>                 解锁密封档案' },
  { text: '  Get-Power / Get-Boat / Get-P9 / Get-Date      读取房间状态' },
  { text: '  whoami / Get-Host / Get-History / Clear-Host / Write-Output' },
];

export function runCommand(raw: string, ctx: TerminalContext): CommandResult {
  const input = raw.trim();
  if (!input) return { lines: [] };
  const argv = input.split(/\s+/).map((arg) => arg.replace(/^["']|["']$/g, ''));
  const args = argv.slice(1);
  // PowerShell 的参数名不区分大小写：-Pattern 和 -pattern 是同一个参数
  const flag = (name: string): string | undefined => {
    const i = args.findIndex((arg) => arg.toLowerCase() === `-${name}`);
    return i < 0 ? undefined : args[i + 1];
  };
  const hasFlag = (name: string): boolean => args.some((arg) => arg.toLowerCase() === `-${name}`);
  const positional = args.filter((arg, i) => !arg.startsWith('-') && !(i > 0 && args[i - 1].startsWith('-')));
  let cmd = ALIASES[(argv[0] ?? '').toLowerCase()] ?? (argv[0] ?? '').toLowerCase();
  // Get-ChildItem 带 -Recurse -Filter 就是按名字找文件，走同一棵树
  if (cmd === 'ls' && hasFlag('recurse') && (flag('filter') || flag('name'))) cmd = 'find';

  const readNode = (arg: string | undefined): { path: string; node: Node | null } => {
    const path = normalize(arg ?? '.', ctx.cwd);
    return { path, node: walk(path) };
  };

  switch (cmd) {
    case 'help':
      return { lines: HELP };

    case 'clear':
      return { lines: [], clear: true };

    case 'pwd':
      return { lines: [{ text: displayPath(ctx.cwd) }] };

    case 'ls': {
      const arg = flag('path') ?? positional[0];
      const { path, node } = readNode(arg);
      if (!node) return { lines: [{ text: `Get-ChildItem : 找不到路径「${arg ?? '.'}」`, tone: 'err' }] };
      if (node.type === 'file') return { lines: [{ text: path.split('/').pop() ?? path }] };
      if (locked(path, ctx.unlocked)) return { lines: [
        { text: `Get-ChildItem : ${displayPath(path)} 权限不足`, tone: 'err' },
        { text: '提示：需要授权码。P-9 记得自己的编号。', tone: 'dim' },
      ] };
      const filter = flag('filter');
      const entries = Object.entries(node.children).filter(([name]) => !filter || matches(name, filter));
      if (!entries.length) return { lines: [{ text: '（空）', tone: 'dim' }] };
      return {
        lines: entries.map(([name, child]) => ({
          text: child.type === 'dir' ? `${name}/` : name,
          tone: child.type === 'dir' ? 'accent' : 'plain',
        })),
      };
    }

    case 'cd': {
      const arg = flag('path') ?? positional[0] ?? '~';
      const target = normalize(arg, ctx.cwd);
      if (locked(target, ctx.unlocked)) return { lines: [
        { text: `Set-Location : ${displayPath(target)} 权限不足`, tone: 'err' },
        { text: '提示：需要授权码。P-9 记得自己的编号。', tone: 'dim' },
      ] };
      const node = walk(target);
      if (!node) return { lines: [{ text: `Set-Location : 找不到路径「${arg}」`, tone: 'err' }] };
      if (node.type !== 'dir') return { lines: [{ text: `Set-Location : 「${arg}」不是目录`, tone: 'err' }] };
      return { lines: [], cwd: target };
    }

    case 'cat': {
      const arg = flag('path') ?? positional[0];
      if (!arg) return { lines: [{ text: '用法: Get-Content <文件>', tone: 'dim' }] };
      const { path, node } = readNode(arg);
      if (locked(path, ctx.unlocked)) return { lines: [{ text: `Get-Content : ${displayPath(path)} 权限不足`, tone: 'err' }] };
      if (!node) return { lines: [{ text: `Get-Content : 找不到文件「${arg}」`, tone: 'err' }] };
      if (node.type === 'dir') return { lines: [{ text: `Get-Content : 「${arg}」是目录`, tone: 'err' }] };
      return { lines: node.lines.map((text) => ({ text })) };
    }

    case 'tree': {
      const arg = flag('path') ?? positional[0];
      const { path, node } = readNode(arg);
      if (!node || node.type !== 'dir') return { lines: [{ text: `tree : 「${arg ?? '.'}」不是目录`, tone: 'err' }] };
      if (locked(path, ctx.unlocked)) return { lines: [{ text: `tree : ${displayPath(path)} 权限不足`, tone: 'err' }] };
      const out: OutputLine[] = [{ text: displayPath(path), tone: 'accent' }];
      const walkTree = (n: DirNode, basePath: string, prefix: string, depth: number) => {
        if (depth > 3) return;
        const entries = Object.entries(n.children);
        entries.forEach(([name, child], i) => {
          const last = i === entries.length - 1;
          const full = `${basePath}/${name}`.replace(/\/+/g, '/');
          if (locked(full, ctx.unlocked)) {
            out.push({ text: `${prefix}${last ? '└─ ' : '├─ '}${name}/ [锁定]`, tone: 'warn' });
            return;
          }
          out.push({ text: `${prefix}${last ? '└─ ' : '├─ '}${name}${child.type === 'dir' ? '/' : ''}`, tone: child.type === 'dir' ? 'accent' : 'dim' });
          if (child.type === 'dir') walkTree(child, full, `${prefix}${last ? '   ' : '│  '}`, depth + 1);
        });
      };
      walkTree(node, path, '', 0);
      return { lines: out.slice(0, 60) };
    }

    case 'find': {
      const pattern = flag('filter') ?? flag('name');
      if (!pattern) return { lines: [{ text: '用法: Get-ChildItem -Recurse -Filter <模式> [-Path <路径>]', tone: 'dim' }] };
      const baseArg = flag('path') ?? positional[0] ?? '.';
      const base = normalize(baseArg, ctx.cwd);
      const node = walk(base);
      if (!node) return { lines: [{ text: `Get-ChildItem : 找不到路径「${baseArg}」`, tone: 'err' }] };
      if (locked(base, ctx.unlocked)) return { lines: [{ text: `Get-ChildItem : ${displayPath(base)} 权限不足`, tone: 'err' }] };
      const all: string[] = [];
      collect(node, base, all, ctx.unlocked);
      const hits = all.filter((p) => matches(p.split('/').pop() ?? '', pattern));
      return { lines: hits.length ? hits.map((text) => ({ text: displayPath(text) })) : [{ text: '没有匹配。', tone: 'dim' }] };
    }

    case 'grep': {
      const psStyle = flag('pattern') !== undefined;
      const needle = flag('pattern') ?? positional[0];
      if (!needle) return { lines: [{ text: '用法: Select-String -Pattern <词> [-Path <路径>]', tone: 'dim' }] };
      const baseArg = flag('path') ?? (psStyle ? positional[0] : positional[1]) ?? '.';
      const base = normalize(baseArg, ctx.cwd);
      const node = walk(base);
      if (!node) return { lines: [{ text: `Select-String : 找不到路径「${baseArg}」`, tone: 'err' }] };
      if (locked(base, ctx.unlocked)) return { lines: [{ text: `Select-String : ${displayPath(base)} 权限不足`, tone: 'err' }] };
      const hits: OutputLine[] = [];
      const scan = (n: Node, p: string) => {
        if (locked(p, ctx.unlocked)) return;
        if (n.type === 'file') {
          n.lines.forEach((line, i) => {
            if (line.includes(needle)) hits.push({ text: `${displayPath(p)}:${i + 1}: ${line}`, tone: 'plain' });
          });
          return;
        }
        for (const [name, child] of Object.entries(n.children)) scan(child, `${p}/${name}`.replace(/\/+/g, '/'));
      };
      scan(node, base);
      return { lines: hits.length ? hits.slice(0, 40) : [{ text: `没有找到「${needle}」。`, tone: 'dim' }] };
    }

    case 'unlock': {
      const code = flag('code') ?? positional[0];
      if (!code) return { lines: [{ text: '用法: Unlock-Archive -Code <授权码>', tone: 'dim' }] };
      if (code === AUTHORIZATION_CODE) {
        return {
          lines: [
            { text: '授权通过。密封档案已挂载。', tone: 'ok' },
            { text: `路径：${displayPath('/sealed')}`, tone: 'dim' },
          ],
          unlocked: true,
        };
      }
      return { lines: [{ text: '授权码不对。', tone: 'err' }] };
    }

    case 'power': {
      const power = ctx.room?.power;
      if (power === undefined) return { lines: [{ text: '电源读数不可用。', tone: 'dim' }] };
      const state = power <= 5 ? '断电' : power <= 12 ? '低电' : '正常';
      return {
        lines: [
          { text: `电量 ${power.toFixed(1)}% · ${state}`, tone: power <= 12 ? 'warn' : 'ok' },
          { text: '顶灯：自动 · 配电箱：在线', tone: 'dim' },
        ],
      };
    }

    case 'boat':
      return {
        lines: [
          { text: `记录到的船期：${ctx.room?.boatVisits ?? 0} 次`, tone: 'accent' },
          { text: '窗台每一道划痕算一次。', tone: 'dim' },
        ],
      };

    case 'p9':
      return {
        lines: [
          { text: 'P-9 · 陪护机 · 3088-P9-0417', tone: 'accent' },
          { text: '右臂：离线 · 核心：低功耗脉冲', tone: 'dim' },
          { text: '它只在你说话时回答。', tone: 'dim' },
        ],
      };

    case 'date':
      return { lines: [{ text: ctx.room?.date ?? '3088', tone: 'plain' }] };

    case 'whoami':
      return { lines: [{ text: 'SECTOR07\\visitor', tone: 'plain' }, { text: '权限：只读（除非你知道授权码）', tone: 'dim' }] };

    case 'uname':
      return { lines: [{ text: 'Windows PowerShell 5.1 · Sector07 build 3088', tone: 'plain' }] };

    case 'history':
      return { lines: [{ text: '用 ↑ ↓ 翻历史，Tab 补全。', tone: 'dim' }] };

    case 'echo':
      return { lines: [{ text: args.join(' ') }] };

    case 'run':
      return { lines: [{ text: '运行入口在编辑器里，这里跑不了。', tone: 'warn' }] };

    default:
      return { lines: [{ text: `${cmd}: 无法识别 cmdlet。输入 Get-Help 看看。`, tone: 'err' }] };
  }
}

/** 补全时先给规范 cmdlet 的大小写，再给别名 */
const CMDLET_NAMES = [
  'Get-Help', 'Get-ChildItem', 'Set-Location', 'Get-Location', 'Get-Content',
  'Select-String', 'tree', 'Unlock-Archive', 'Get-Power', 'Get-Boat', 'Get-P9',
  'Get-Date', 'whoami', 'Get-Host', 'Get-History', 'Clear-Host', 'Write-Output',
];
const seenCommands = new Set<string>();
const COMMANDS = [...CMDLET_NAMES, ...Object.keys(ALIASES)].filter((name) => {
  const key = name.toLowerCase();
  if (seenCommands.has(key)) return false;
  seenCommands.add(key);
  return true;
});

/** Tab 补全：cmdlet 名或当前目录下的文件名 */
export function complete(input: string, ctx: TerminalContext): string | null {
  const value = input;
  if (!value.trim()) return null;
  const parts = value.split(/\s+/);
  if (parts.length === 1) {
    const hits = COMMANDS.filter((c) => c.toLowerCase().startsWith(parts[0].toLowerCase()));
    return hits.length === 1 ? `${hits[0]} ` : null;
  }
  const rawLast = parts[parts.length - 1];
  const separator = rawLast.includes('\\') ? '\\' : '/';
  const last = rawLast.replace(/\\/g, '/');
  const slash = last.lastIndexOf('/');
  const dirPart = slash >= 0 ? last.slice(0, slash + 1) : '';
  const prefix = slash >= 0 ? last.slice(slash + 1) : last;
  const basePath = normalize(dirPart || '.', ctx.cwd);
  if (locked(basePath, ctx.unlocked)) return null;
  const node = walk(basePath);
  if (!node || node.type !== 'dir') return null;
  const hits = Object.keys(node.children).filter((name) => name.toLowerCase().startsWith(prefix.toLowerCase()));
  if (hits.length !== 1) return null;
  const hit = hits[0];
  const isDir = node.children[hit].type === 'dir';
  parts[parts.length - 1] = `${dirPart}${hit}${isDir ? '/' : ''}`.replace(/\//g, separator);
  return parts.join(' ');
}

/** 供界面显示提示符 */
export function promptPath(cwd: string): string {
  return displayPath(cwd);
}
