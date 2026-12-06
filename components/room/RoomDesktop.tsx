'use client';

/**
 * 3088 房间里那台电脑：全屏 Windows 11 风格桌面。
 * 档案在 Edge 风格浏览器里；编辑器、扫雷、音乐是真应用；外部链接也在桌面浏览器窗口打开。
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { Locale } from '@/config/site';
import { getRoomClock, getRoomDate } from './room-date';
import { complete as completeTerminal, promptPath, runCommand, type OutputLine } from './terminal-fs';
import { loadDesktop, saveDesktop, type DesktopState } from './desktop-state';
import {
  loadTracks,
  next as nextTrack,
  pause as pauseMusic,
  play as playMusic,
  prev as prevTrack,
  refreshFeedTracks,
  restoreTrack,
  seek as seekMusic,
  setMuted as setMusicMuted,
  setVolume as setMusicVolume,
  toggle as togglePlayback,
  useMusic,
} from './music-player';
import { addFeed, removeFeed, useFeeds } from './music-feeds';
import type { RoomState, BoatChoice } from './room-state';
import { POWER_CRITICAL, applyBoatChoice, canOperateRobot, markDiscovered, recordWork } from './room-state';
import { parseArticle } from './article';
import ArticleBlocks from './ArticleBlocks';
import { subscribePcCommands } from './pc-bus';
import { drainComputer, isComputerDead, useComputerPower } from './computer-power';
import { canReachComputer, setAirplane, setBluetooth, usePcLink } from './pc-link';
import type { PcCommand } from '@/lib/room-bus';
import { transform as transpileTypeScript } from 'sucrase';
import ChatMarkdown from '@/components/ChatMarkdown';
import {
  FILE_BY_ID,
  PROGRAM_FILES,
  PROGRAM_FILE_NAMES,
  normalizeProgramFile,
  type ProgramFileId,
  type ProgramFileName,
} from '@/lib/program-files';
import { TOOLKIT_TOOLS, findToolkitEntry, toolkitLabel, toolkitUrl } from '@/lib/toolkit-catalog';

type Work = { title: string; year: string; description: string; tags: string[]; link?: string; github?: string; content?: string };
type Post = { title: string; date: string; description: string; readingTime: string; tags: string[]; content: string };
type Profile = { intro: string; facts: ReadonlyArray<readonly [string, string]> };

type AppId = 'explorer' | 'browser' | 'editor' | 'terminal' | 'cocos' | 'trae' | 'codex' | 'robot' | 'mines' | 'music' | 'web';
type GlyphName = AppId | 'pc' | 'recycle';
type BrowserTab = 'archive' | 'about' | 'log' | 'tools';
type EditorMode = ProgramFileId;
type ExplorerFolder = 'home' | 'music' | 'photos' | 'archive' | 'log' | 'recycle';
type Cell = { mine: boolean; revealed: boolean; flagged: boolean; adjacent: number };
type ContextMenu =
  | { kind: 'desktop'; x: number; y: number }
  | { kind: 'icon'; x: number; y: number; id: AppId }
  | { kind: 'window'; x: number; y: number; id: AppId }
  | { kind: 'taskbar'; x: number; y: number }
  | { kind: 'taskapp'; x: number; y: number; id: AppId }
  | { kind: 'text'; x: number; y: number };

const DESKTOP_IDS: AppId[] = ['explorer', 'browser', 'editor', 'terminal', 'cocos', 'trae', 'codex', 'robot', 'mines', 'music'];
const ALL_IDS: AppId[] = [...DESKTOP_IDS, 'web'];
/** 八个方向的拖拽把手 */
const RESIZE_DIRS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const;
const WINDOW_W: Record<AppId, number> = {
  explorer: 720, browser: 820, editor: 780, terminal: 700, cocos: 560, trae: 560, codex: 560, robot: 620, mines: 420, music: 600, web: 860,
};
const WINDOW_H: Record<AppId, number> = {
  explorer: 460, browser: 560, editor: 540, terminal: 420, cocos: 380, trae: 380, codex: 380, robot: 560, mines: 480, music: 560, web: 580,
};

/** 拖边改大小的下限与可视上限（上限和 CSS 的 max-width / max-height 保持一致） */
const MIN_WIN_W = 320;
const MIN_WIN_H = 200;
const maxWinW = () => Math.max(MIN_WIN_W, Math.round(window.innerWidth * 0.94));
const maxWinH = () => Math.max(MIN_WIN_H, Math.round(window.innerHeight - 84));

const defaultSizes = (): Record<AppId, { w: number; h: number }> => ALL_IDS.reduce((acc, id) => {
  acc[id] = { w: WINDOW_W[id], h: WINDOW_H[id] };
  return acc;
}, {} as Record<AppId, { w: number; h: number }>);

const emptyFlags = (): Record<AppId, boolean> => ALL_IDS.reduce((acc, id) => {
  acc[id] = false;
  return acc;
}, {} as Record<AppId, boolean>);

const defaultPositions = (): Record<AppId, { x: number; y: number }> => ({
  explorer: { x: 80, y: 48 },
  browser: { x: 120, y: 58 },
  editor: { x: 180, y: 78 },
  terminal: { x: 220, y: 110 },
  cocos: { x: 220, y: 62 },
  trae: { x: 260, y: 88 },
  codex: { x: 300, y: 70 },
  robot: { x: 340, y: 54 },
  mines: { x: 300, y: 96 },
  music: { x: 340, y: 46 },
  web: { x: 150, y: 66 },
});

const DEFAULT_HTML = `<!doctype html>
<html lang="zh">
<head>
<meta charset="utf-8">
<title>3088 · 值班中</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#0b1117;color:#d7e5ea;font:14px/1.6 system-ui,sans-serif}
.wrap{max-width:520px;margin:0 auto;padding:26px}
header{display:flex;justify-content:space-between;align-items:center;padding-bottom:14px;border-bottom:1px solid #24323c;letter-spacing:.08em}
header span{color:#e8f4f7}
header em{color:#6f8794;font-style:normal;font-size:11px}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:18px 0}
.cell{padding:12px;border:1px solid #24323c;border-radius:6px;background:#111a22}
.cell small{display:block;color:#7f97a4;font-size:10px}
.cell b{display:block;margin:4px 0 8px;font-size:20px;font-weight:500}
.cell i{display:block;height:3px;border-radius:2px;background:#4fc3a1}
section{border:1px solid #24323c;border-radius:6px;background:#111a22;padding:14px 16px}
h2{margin:0 0 10px;font-size:12px;font-weight:500;color:#9edcc8;letter-spacing:.1em}
li{margin:6px 0;color:#c7d7de}
button{margin-top:16px;padding:8px 14px;border:1px solid #4fc3a1;border-radius:5px;background:transparent;color:#9edcc8;cursor:pointer}
button:hover{background:rgba(79,195,161,.12)}
</style>
</head>
<body>
<div class="wrap">
<header><span>3088 / 值班中</span><em>SECTOR 07</em></header>
<div class="grid">
<div class="cell"><small>电力</small><b>41%</b><i style="width:41%"></i></div>
<div class="cell"><small>淡水</small><b>18L</b><i style="width:60%"></i></div>
<div class="cell"><small>口粮</small><b>12</b><i style="width:44%"></i></div>
</div>
<section><h2>今晚</h2><ul><li>门不开。</li><li>等船。</li><li>P-9 守着。</li></ul></section>
<button onclick="this.textContent='收到。'">确认值守</button>
</div>
</body>
</html>`;

const DEFAULT_ROBOT_CODE = [
  '// 让陪护机说句话，挥挥手，再跳一段',
  "robot.say('你好，我是陪护机 P-9。');",
  'robot.wave();',
  "robot.dance('groove', 6);",
  "log('指令已执行');",
].join('\n');

/** 新文件第一次打开时的模板：HTML 和机器人脚本继续用原来的内容 */
function initialForId(id: EditorMode): string {
  const name = FILE_BY_ID[id]?.name;
  if (name === 'index.html') return DEFAULT_HTML;
  if (name === 'robot.js') return DEFAULT_ROBOT_CODE;
  return PROGRAM_FILES[name ?? 'main.py'].initial;
}

/** TypeScript 先在浏览器里转译成 JS，再交给机器人脚本运行时 */
function runnableCode(id: EditorMode, code: string): string {
  if (id !== 'ts') return code;
  try {
    return transpileTypeScript(code, { transforms: ['typescript'] }).code;
  } catch (error) {
    return `log('TypeScript 编译失败：${error instanceof Error ? error.message : String(error)}');`;
  }
}

const uiText = {
  zh: {
    start: '开始', search: '搜索应用、文件和设置', searchShort: '搜索', pinned: '已固定', shutdown: '返回房间',
    explorer: '文件资源管理器', browser: 'Microsoft Edge', editor: 'Visual Studio Code', terminal: 'Windows PowerShell', cocos: 'Cocos Creator', trae: 'Trae', codex: 'Codex', robot: '陪护机 P-9', mines: '扫雷', music: '音乐', web: 'Microsoft Edge',
    pc: '此电脑', recycle: '回收站', appMissing: '3088 年只剩图标，程序本体已经丢失。', openRobotChat: '和 P-9 说话',
    address: '地址', run: '运行', clear: '清空', preview: '预览', source: '代码',
    htmlMode: '网页', robotMode: '机器人', output: '输出',
    newGame: '新一局', flags: '旗子', minesLeft: '地雷', won: '这片区域安全了。', lost: '踩到雷了。再来一次。',
    musicEmpty: '这台机器里没有留下音频。',
    musicFail: '这段音频放不出来。',
    musicPlaylist: '播放列表',
    musicFeeds: 'RSS 订阅',
    musicFeedPlaceholder: '粘贴播客 / 音乐 RSS 地址',
    musicFeedAdd: '添加',
    musicFeedBusy: '读取中',
    musicFeedRemove: '移除',
    musicFeedRefresh: '重新读取',
    musicFeedTip: '订阅只存在这台机器上；音频直接来自你填的 RSS。',
    musicFeedFound: '已加入订阅，找到 {n} 首。',
    musicFeedNoTracks: '这个订阅里没有可播放的音频。',
    musicFeedPartial: '部分订阅没读出来：{msg}',
    musicFeedScheme: '只支持 http / https 地址。',
    musicFeedRemoved: '已移除订阅。',
    musicFeedFail: '订阅读取失败。',
    musicNowPlaying: 'NOW PLAYING',
    closeFile: '关闭文件',
    noFileOpen: '没有打开的文件。',
    musicUnknownArtist: '未知演奏者',
    play: '播放', pause: '暂停',
    lowPower: '电量太低，应用打不开。',
    closeWindow: '关闭窗口', minimize: '最小化', maximize: '最大化', restore: '还原',
    contextView: '查看', contextRefresh: '刷新', contextNew: '新建', contextTerminal: '在终端中打开', contextPersonalize: '个性化',
    contextOpen: '打开', contextProperties: '属性', contextTaskManager: '任务管理器', contextTaskSettings: '任务栏设置',
    contextUndo: '撤销', contextCopy: '复制', contextPaste: '粘贴', contextSelectAll: '全选', refreshed: '桌面已刷新。',
    quick: '快速设置', notice: '通知', wifi: '网络', volume: '音量', brightness: '亮度',
    airplane: '飞行模式', powerSave: '节电模式', bluetooth: '蓝牙', project: '投影', allSettings: '所有设置',
    folderHome: '主页', folderMusic: '音乐', folderPhotos: '图集', folderArchive: '档案', folderLog: '日志', folderTools: '工具', folderRecycle: '回收站',
    photoName: '合照_01.png', photoSize: '1.1 MB · 1024 × 920', photoAlt: '桌上的那张合照',
    photoDownload: '下载原图',
    emptyRecycle: '回收站是空的。3088 年没有东西可扔。', noNotice: '没有新通知。船还没来。',
    webNote: '如果站点禁止被嵌入，这里会显示空白；那是站点本身的限制，不是房间断网。',
    pcNoApp: '这台机器上没有这个程序。',
    pcRanPage: '页面已经在预览里跑起来了。',
    pcRanScript: '脚本跑完了，输出在下面。',
    linkOn: 'P-9 · 蓝牙已连接',
    linkOff: 'P-9 · 未连接',
    pcBattery: '这台机器的电芯',
    pcDead: '电芯空了，屏幕熄了。',
  },
  en: {
    start: 'Start', search: 'Search apps, files and settings', searchShort: 'Search', pinned: 'Pinned', shutdown: 'Back to room',
    explorer: 'File Explorer', browser: 'Microsoft Edge', editor: 'Visual Studio Code', terminal: 'Windows PowerShell', cocos: 'Cocos Creator', trae: 'Trae', codex: 'Codex', robot: 'P-9 Companion', mines: 'Minesweeper', music: 'Music', web: 'Microsoft Edge',
    pc: 'This PC', recycle: 'Recycle Bin', appMissing: 'Only the icon survived in 3088. The program itself is gone.', openRobotChat: 'Talk to P-9',
    address: 'Address', run: 'Run', clear: 'Clear', preview: 'Preview', source: 'Code',
    htmlMode: 'Web', robotMode: 'Robot', output: 'Output',
    newGame: 'New game', flags: 'Flags', minesLeft: 'Mines', won: 'The area is clear.', lost: 'You hit a mine. Try again.',
    musicEmpty: 'No audio left on this machine.',
    musicFail: 'This track won’t play.',
    musicPlaylist: 'Playlist',
    musicFeeds: 'RSS feeds',
    musicFeedPlaceholder: 'Paste a podcast or music RSS URL',
    musicFeedAdd: 'Add',
    musicFeedBusy: 'Loading',
    musicFeedRemove: 'Remove',
    musicFeedRefresh: 'Reload',
    musicFeedTip: 'Subscriptions stay on this device; audio streams straight from the feed you entered.',
    musicFeedFound: 'Subscribed. Found {n} tracks.',
    musicFeedNoTracks: 'No playable audio in this feed.',
    musicFeedPartial: 'Some feeds failed: {msg}',
    musicFeedScheme: 'Only http / https URLs are supported.',
    musicFeedRemoved: 'Subscription removed.',
    musicFeedFail: 'Could not load the feed.',
    musicNowPlaying: 'NOW PLAYING',
    closeFile: 'Close file',
    noFileOpen: 'No file open.',
    musicUnknownArtist: 'Unknown artist',
    play: 'Play', pause: 'Pause',
    lowPower: 'Power too low. The app will not open.',
    closeWindow: 'Close window', minimize: 'Minimise', maximize: 'Maximise', restore: 'Restore',
    contextView: 'View', contextRefresh: 'Refresh', contextNew: 'New', contextTerminal: 'Open in terminal', contextPersonalize: 'Personalise',
    contextOpen: 'Open', contextProperties: 'Properties', contextTaskManager: 'Task Manager', contextTaskSettings: 'Taskbar settings',
    contextUndo: 'Undo', contextCopy: 'Copy', contextPaste: 'Paste', contextSelectAll: 'Select all', refreshed: 'Desktop refreshed.',
    quick: 'Quick settings', notice: 'Notifications', wifi: 'Network', volume: 'Volume', brightness: 'Brightness',
    airplane: 'Airplane mode', powerSave: 'Power saver', bluetooth: 'Bluetooth', project: 'Cast', allSettings: 'All settings',
    folderHome: 'Home', folderMusic: 'Music', folderPhotos: 'Gallery', folderArchive: 'Archive', folderLog: 'Log', folderTools: 'Tools', folderRecycle: 'Recycle Bin',
    photoName: 'group_01.png', photoSize: '1.1 MB · 1024 × 920', photoAlt: 'The photograph on the desk',
    photoDownload: 'Download original',
    emptyRecycle: 'The recycle bin is empty. There is nothing to throw away in 3088.', noNotice: 'No new notifications. The boat has not come yet.',
    webNote: 'If the site refuses to be embedded, this frame stays blank. That is the site’s rule, not the room’s network.',
    pcNoApp: 'There is no such program on this machine.',
    pcRanPage: 'The page is running in the preview.',
    pcRanScript: 'The script finished; output is below.',
    linkOn: 'P-9 · Bluetooth connected',
    linkOff: 'P-9 · Not connected',
    pcBattery: 'This machine’s cell',
    pcDead: 'The cell is empty. The screen went out.',
  },
} as const;

type InfoAppId = 'cocos' | 'trae' | 'codex' | 'robot';
const appInfoText = {
  zh: {
    cocos: {
      subtitle: '游戏引擎 · 旧世界遗物',
      body: 'Cocos Creator 的图标还留在桌面上。鹿码人曾用它把抽象逻辑做成能玩的交互；现在引擎本体已经不在了，只剩这段说明和几行再也跑不起来的脚本。',
      facts: [] as ReadonlyArray<readonly [string, string]>,
    },
    trae: {
      subtitle: 'AI 代码编辑器 · 旧世界遗物',
      body: 'Trae 是鹿码人用过的 AI 编辑器。它擅长把想法快速写成原型；3088 年没有云端，也没有模型，只有一个空壳图标提醒他曾经还能这样写代码。',
      facts: [] as ReadonlyArray<readonly [string, string]>,
    },
    codex: {
      subtitle: '代码代理 · 旧世界遗物',
      body: 'Codex 曾经能替人把一段意图变成代码。现在它沉默了；这台电脑里唯一还能执行指令的代理，是角落里那台被叫作 P-9 的陪护机。',
      facts: [] as ReadonlyArray<readonly [string, string]>,
    },
    robot: {
      subtitle: '陪护机',
      body: '',
      facts: [
        ['厂家', '和众工业 / Hezhong Industries'],
        ['型号', 'P-9 · 3088-P9-0417'],
        ['功能', '陪护 / 房间中控'],
        ['生产时间', '3081 年 11 月'],
      ] as ReadonlyArray<readonly [string, string]>,
    },
  },
  en: {
    cocos: {
      subtitle: 'Game engine · relic of the old world',
      body: 'The Cocos Creator icon is still here. LuMaRen once used it to turn abstract logic into playable interactions. The engine itself is gone; only this note and a few scripts that will never run remain.',
      facts: [] as ReadonlyArray<readonly [string, string]>,
    },
    trae: {
      subtitle: 'AI code editor · relic of the old world',
      body: 'Trae was the AI editor LuMaRen used to prototype ideas quickly. In 3088 there is no cloud and no model, only an empty icon reminding him that code once came that easily.',
      facts: [] as ReadonlyArray<readonly [string, string]>,
    },
    codex: {
      subtitle: 'Coding agent · relic of the old world',
      body: 'Codex used to turn intent into code. It is silent now. The only agent in this machine that still executes instructions is the companion unit in the corner, called P-9.',
      facts: [] as ReadonlyArray<readonly [string, string]>,
    },
    robot: {
      subtitle: 'Companion unit',
      body: '',
      facts: [
        ['Manufacturer', 'Hezhong Industries'],
        ['Model', 'P-9 · 3088-P9-0417'],
        ['Function', 'Companion / room control'],
        ['Produced', 'November 3081'],
      ] as ReadonlyArray<readonly [string, string]>,
    },
  },
} as const;

function createBoard(size: number, totalMines: number, safeRow: number, safeCol: number): Cell[][] {
  const board: Cell[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => ({ mine: false, revealed: false, flagged: false, adjacent: 0 })),
  );
  const candidates: Array<[number, number]> = [];
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (Math.abs(row - safeRow) <= 1 && Math.abs(col - safeCol) <= 1) continue;
      candidates.push([row, col]);
    }
  }
  for (let i = candidates.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  candidates.slice(0, totalMines).forEach(([row, col]) => { board[row][col].mine = true; });
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      let count = 0;
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          const r = row + dr;
          const c = col + dc;
          if (r >= 0 && r < size && c >= 0 && c < size && board[r][c].mine) count += 1;
        }
      }
      board[row][col].adjacent = count;
    }
  }
  return board;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function formatAudioTime(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '00:00';
  const total = Math.floor(value);
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

function TrayGlyph({ type }: { type: 'wifi' | 'volume' | 'bell' | 'power' }) {
  const common = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  if (type === 'wifi') {
    return <svg {...common}><path d="M3.5 9.2a13 13 0 0 1 17 0M6.7 12.9a8.2 8.2 0 0 1 10.6 0M10 16.5a3.4 3.4 0 0 1 4 0" /><circle cx="12" cy="19.5" r="1" fill="currentColor" stroke="none" /></svg>;
  }
  if (type === 'volume') {
    return <svg {...common}><path d="M4 9.5v5h3.2L12 18.5v-13L7.2 9.5H4Z" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /></svg>;
  }
  if (type === 'bell') {
    return <svg {...common}><path d="M18 8.5a6 6 0 1 0-12 0c0 6-2 6.5-2 7.5h16c0-1-2-1.5-2-7.5Z" /><path d="M10 20h4" /></svg>;
  }
  return <svg {...common}><path d="M12 3v9" /><path d="M7.1 6.4a8 8 0 1 0 9.8 0" /></svg>;
}

function SearchGlyph({ large = false }: { large?: boolean }) {
  const size = large ? 20 : 17;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5 21 21" />
    </svg>
  );
}

function AppGlyph({ name }: { name: GlyphName }) {
  const shapes: Record<GlyphName, ReactNode> = {
    pc: (
      <>
        <rect x="7" y="10" width="34" height="25" rx="4" fill="#e8f1fa" />
        <rect x="10" y="13" width="28" height="19" rx="2" fill="#0b2b4a" />
        <path d="M13 17l8-2v7l-8 2z" fill="#4cc2ff" />
        <path d="M23 15l12-2v7l-12 2z" fill="#2d7fc4" />
        <path d="M21 35h6l2 5H19z" fill="#b8c6d3" />
        <rect x="15" y="40" width="18" height="2" rx="1" fill="#9aa9b7" />
      </>
    ),
    explorer: (
      <>
        <path d="M6 16a4 4 0 0 1 4-4h9l4 4h15a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z" fill="#ffd45c" />
        <path d="M6 23h36v13a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z" fill="#f0a31a" />
        <path d="M10 27h28" stroke="#fff" strokeOpacity=".32" strokeWidth="2" />
      </>
    ),
    browser: edgeShape(),
    web: edgeShape(),
    editor: (
      <>
        <path d="M17 13 8 24l9 11" stroke="#fff" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M31 13l9 11-9 11" stroke="#fff" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M27 10 21 38" stroke="#9fe0ff" strokeWidth="2.5" strokeLinecap="round" />
      </>
    ),
    terminal: (
      <>
        <rect x="5" y="10" width="38" height="28" rx="4" fill="#0a1c30" />
        <path d="M5 14a4 4 0 0 1 4-4h30a4 4 0 0 1 4 4v3H5z" fill="#21486d" />
        <circle cx="11" cy="14" r="1.4" fill="#8fd4ee" />
        <circle cx="16" cy="14" r="1.4" fill="#8fd4ee" />
        <path d="M12 23l6 4-6 4" stroke="#7fe3c0" strokeWidth="2.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M22 32h11" stroke="#d9ecf7" strokeWidth="2.6" strokeLinecap="round" />
      </>
    ),
    cocos: (
      <>
        <path d="M35 14a13 13 0 1 0 0 20" stroke="#fff" strokeWidth="5" fill="none" strokeLinecap="round" />
        <circle cx="24" cy="24" r="4.5" fill="#fff" />
        <path d="M28 12l4 3-3 4" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
    trae: (
      <>
        <path d="M11 13h26v5H29v17h-10V18h-8z" fill="#fff" />
        <circle cx="34" cy="33" r="4.5" fill="#7cc4ff" />
      </>
    ),
    codex: (
      <>
        <path d="M16 14 8 24l8 10" stroke="#fff" strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M32 14l8 10-8 10" stroke="#fff" strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M27 11 21 37" stroke="#a5b4c4" strokeWidth="2.5" strokeLinecap="round" />
      </>
    ),
    robot: (
      <>
        <rect x="8" y="12" width="32" height="24" rx="7" fill="#e8f1f7" />
        <rect x="11" y="16" width="26" height="13" rx="5" fill="#092333" />
        <path d="M14 22h20" stroke="#4cc2ff" strokeWidth="2" strokeLinecap="round" />
        <circle cx="17" cy="32" r="2" fill="#4cc2ff" />
        <circle cx="31" cy="32" r="2" fill="#7fe3c0" />
        <path d="M24 8v4" stroke="#b8c6d3" strokeWidth="2" strokeLinecap="round" />
        <circle cx="24" cy="7" r="2" fill="#b8c6d3" />
      </>
    ),
    mines: (
      <>
        <rect x="9" y="9" width="30" height="30" rx="6" fill="#fff" fillOpacity=".92" />
        <path d="M24 11v22" stroke="#d13438" strokeWidth="3" strokeLinecap="round" />
        <path d="M24 14c7 0 12 4 12 9H24z" fill="#d13438" />
        <rect x="18" y="32" width="12" height="3" rx="1.5" fill="#d13438" />
      </>
    ),
    music: (
      <path d="M29 10v18a6 6 0 1 1-4-5.7V15l13-3v13a6 6 0 1 1-4-5.7V9z" fill="#fff" />
    ),
    recycle: (
      <>
        <path d="M13 16h22l-2 21H15z" fill="#e8f1f6" fillOpacity=".95" />
        <path d="M11 13h26" stroke="#a8bbc5" strokeWidth="3" strokeLinecap="round" />
        <path d="M20 13v-3h8v3" stroke="#a8bbc5" strokeWidth="2" fill="none" />
        <path d="M20 22l4 5 4-5" stroke="#8aa0ad" strokeWidth="2" fill="none" />
      </>
    ),
  };
  return <span className={`app-glyph ${name}`}><svg viewBox="0 0 48 48" aria-hidden="true">{shapes[name]}</svg></span>;
}

function edgeShape(): ReactNode {
  return (
    <>
      <path d="M9 27c4-10 14-15 26-12 3 1 5 3 6 5-8-4-19-1-24 7-2 3-3 7-3 11C10 35 8 31 9 27z" fill="#fff" fillOpacity=".95" />
      <path d="M9 28c2 8 9 13 19 12 5-.5 9-3 12-7-6 4-15 5-22 1-4-2-7-5-9-6z" fill="#bfefff" fillOpacity=".92" />
    </>
  );
}

export default function RoomDesktop({
  hidden = false, locale, brand, email, works, posts, profile, roomState, muted, onClose, onRunRobot,
}: {
  /** 桌面一直挂载着执行指令，平时只是把画面藏起来 */
  hidden?: boolean;
  locale: Locale;
  brand: string;
  email: string;
  works: Work[];
  posts: Post[];
  profile: Profile;
  roomState: RoomState;
  muted: boolean;
  onClose: () => void;
  onRunRobot: (source: string) => string[];
}) {
  const t = uiText[locale];
  const [clock, setClock] = useState(getRoomClock);
  const [openWindows, setOpenWindows] = useState<Record<AppId, boolean>>(() => ({ ...emptyFlags(), browser: true }));
  const [focused, setFocused] = useState<AppId>('browser');
  const [positions, setPositions] = useState<Record<AppId, { x: number; y: number }>>(defaultPositions);
  const [sizes, setSizes] = useState<Record<AppId, { w: number; h: number }>>(defaultSizes);
  const [startOpen, setStartOpen] = useState(false);
  const [trayPanel, setTrayPanel] = useState<'quick' | 'notice' | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenu | null>(null);
  const [toast, setToast] = useState('');
  const [maximized, setMaximized] = useState<Record<AppId, boolean>>(emptyFlags);
  const [minimized, setMinimized] = useState<Record<AppId, boolean>>(emptyFlags);
  const [browserTab, setBrowserTab] = useState<BrowserTab>('archive');
  const [workIndex, setWorkIndex] = useState<number | null>(null);
  const [postIndex, setPostIndex] = useState<number | null>(null);
  const [explorerFolder, setExplorerFolder] = useState<ExplorerFolder>('home');
  const [webUrl, setWebUrl] = useState('');
  const [webTitle, setWebTitle] = useState('');
  const [brightness, setBrightness] = useState(1);
  const [quickToggles, setQuickToggles] = useState({ airplane: false, powerSave: false, bluetooth: true });

  const [editorMode, setEditorMode] = useState<EditorMode>('html');
  /** 编辑器里打开着的文件：× 能真的关掉，关光了给一个空的占位 */
  const [openFiles, setOpenFiles] = useState<EditorMode[]>(['html', 'robot']);
  const [htmlCode, setHtmlCode] = useState(DEFAULT_HTML);
  const [previewHtml, setPreviewHtml] = useState(DEFAULT_HTML);
  const [robotCode, setRobotCode] = useState(DEFAULT_ROBOT_CODE);
  /** 白名单里其他语言的源码：Python / TypeScript / C / Java / Go / Rust 等 */
  const [extraCode, setExtraCode] = useState<Record<string, string>>({});
  const [robotOutput, setRobotOutput] = useState('');
  /** CSS / JSON / Markdown 的预览内容，跟着编辑器里的源码走 */
  const [assetPreview, setAssetPreview] = useState('');

  const fileDef = FILE_BY_ID[editorMode] ?? FILE_BY_ID.html;
  const codeOf = (id: EditorMode) => (
    id === 'html' ? htmlCode : id === 'robot' ? robotCode : extraCode[id] ?? initialForId(id)
  );
  const setCode = (id: EditorMode, value: string) => {
    if (id === 'html') setHtmlCode(value);
    else if (id === 'robot') setRobotCode(value);
    else setExtraCode((prev) => ({ ...prev, [id]: value }));
  };

  const [board, setBoard] = useState<Cell[][] | null>(null);
  const [gameState, setGameState] = useState<'ready' | 'playing' | 'won' | 'lost'>('ready');
  const [flags, setFlags] = useState(10);

  // 音乐状态在房间级播放器里，桌面只是它的一个界面
  const music = useMusic();
  const { tracks, index: trackIndex, playing: musicOn, time: audioTime, duration: audioDuration } = music;
  const feeds = useFeeds();
  const [showFeeds, setShowFeeds] = useState(false);
  const [feedInput, setFeedInput] = useState('');
  const [feedBusy, setFeedBusy] = useState(false);
  const [feedNote, setFeedNote] = useState('');
  // 这台机器有自己的电芯，和屋里的电不是一个账本
  const computerPower = useComputerPower();
  const link = usePcLink();
  const linked = link.bluetooth && !link.airplane;
  const dragRef = useRef<{ id: AppId; dx: number; dy: number } | null>(null);
  const resizeRef = useRef<{
    id: AppId;
    /** n/s/e/w 的组合，如 'se' 表示右下角 */
    dir: string;
    startX: number;
    startY: number;
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const psInputRef = useRef<HTMLInputElement | null>(null);
  const [terminalInput, setTerminalInput] = useState('');
  const [terminalLines, setTerminalLines] = useState<OutputLine[]>([]);
  const [termCwd, setTermCwd] = useState('/home/luma');
  const [termUnlocked, setTermUnlocked] = useState(false);
  const [termHistory, setTermHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const termScrollRef = useRef<HTMLDivElement | null>(null);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const toastTimer = useRef<number | null>(null);
  const currentTrack = tracks[trackIndex] ?? null;
  const [hydrated, setHydrated] = useState(false);

  const notify = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3600);
  }, []);

  /* ---- 恢复上次离开时的桌面：窗口、终端、编辑器、音乐 ---- */
  useEffect(() => {
    const saved = loadDesktop();
    if (saved) {
      const flags = emptyFlags();
      for (const id of saved.open) {
        if (id in flags) flags[id as AppId] = true;
      }
      setOpenWindows(flags);
      const firstOpen = saved.open.find((id) => id in flags) as AppId | undefined;
      if (firstOpen) setFocused(firstOpen);
      setTermCwd(saved.terminal.cwd);
      setTermUnlocked(saved.terminal.unlocked);
      setTermHistory(saved.terminal.history);
      setTerminalLines(saved.terminal.lines);
      const mode = saved.editor.mode as EditorMode;
      setEditorMode(mode in FILE_BY_ID ? mode : 'html');
      if (saved.editor.html) { setHtmlCode(saved.editor.html); setPreviewHtml(saved.editor.html); }
      if (saved.editor.robot) setRobotCode(saved.editor.robot);
      setExtraCode(saved.editor.files ?? {});
      restoreTrack(saved.music.trackIndex);
      if (['home', 'music', 'archive', 'log', 'recycle'].includes(saved.explorerFolder)) {
        setExplorerFolder(saved.explorerFolder as ExplorerFolder);
      }
      if (['archive', 'about', 'log', 'tools'].includes(saved.browserTab)) {
        setBrowserTab(saved.browserTab as BrowserTab);
      }
      // 窗口回到离开时的位置；换了更小的屏幕就拉回可视范围
      const entries = Object.entries(saved.positions);
      if (entries.length) {
        const maxX = Math.max(0, window.innerWidth - 200);
        const maxY = Math.max(0, window.innerHeight - 90);
        setPositions((prev) => {
          const next = { ...prev };
          for (const [id, point] of entries) {
            if (!(id in next)) continue;
            next[id as AppId] = {
              x: Math.min(Math.max(0, point.x), maxX),
              y: Math.min(Math.max(0, point.y), maxY),
            };
          }
          return next;
        });
      }
      // 窗口大小同样恢复，但夹回当前屏幕能容纳的范围
      const sizeEntries = Object.entries(saved.sizes);
      if (sizeEntries.length) {
        const maxW = maxWinW();
        const maxH = maxWinH();
        setSizes((prev) => {
          const next = { ...prev };
          for (const [id, box] of sizeEntries) {
            if (!(id in next)) continue;
            next[id as AppId] = {
              w: Math.min(Math.max(MIN_WIN_W, box.w), maxW),
              h: Math.min(Math.max(MIN_WIN_H, box.h), maxH),
            };
          }
          return next;
        });
      }
    }
    setHydrated(true);
  }, []);

  /* ---- 操作后写回，下次进来接着用 ---- */
  const snapshotRef = useRef<DesktopState | null>(null);
  useEffect(() => {
    if (!hydrated) return;
    snapshotRef.current = {
      open: (Object.keys(openWindows) as AppId[]).filter((id) => openWindows[id]),
      positions,
      sizes,
      terminal: { cwd: termCwd, unlocked: termUnlocked, history: termHistory, lines: terminalLines.slice(-80) },
      editor: { mode: editorMode, html: htmlCode, robot: robotCode, files: extraCode },
      music: { trackIndex: music.index },
      explorerFolder,
      browserTab,
    };
    const pending = snapshotRef.current;
    const timer = window.setTimeout(() => saveDesktop(pending), 250);
    return () => window.clearTimeout(timer);
  }, [hydrated, openWindows, positions, sizes, termCwd, termUnlocked, termHistory, terminalLines, editorMode, htmlCode, robotCode, extraCode, trackIndex, explorerFolder, browserTab]);

  // 关电脑那一刻可能还在防抖窗口里：走之前把最后一步写掉
  useEffect(() => () => {
    if (snapshotRef.current) saveDesktop(snapshotRef.current);
  }, []);

  useEffect(() => {
    const tick = () => setClock(getRoomClock());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => { void loadTracks(); }, []);

  // 电芯见底：屏幕熄掉，桌面退出。这块电和屋里的电不是一个账本，屋里还有电也救不了它
  useEffect(() => {
    if (computerPower > 0.05) return;
    notify(t.pcDead);
    onClose();
  }, [computerPower, notify, onClose, t.pcDead]);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      const resize = resizeRef.current;
      if (resize) {
        // 拖边改大小：往左/上拖时同时移动窗口，右边/下边保持不动
        const dx = event.clientX - resize.startX;
        const dy = event.clientY - resize.startY;
        let w = resize.w;
        let h = resize.h;
        let x = resize.x;
        let y = resize.y;

        if (resize.dir.includes('e')) w = resize.w + dx;
        if (resize.dir.includes('s')) h = resize.h + dy;
        if (resize.dir.includes('w')) {
          w = resize.w - dx;
          x = resize.x + dx;
        }
        if (resize.dir.includes('n')) {
          h = resize.h - dy;
          y = resize.y + dy;
        }

        // 撞到下限就停住，窗口左/上边不再继续走
        if (w < MIN_WIN_W) { if (resize.dir.includes('w')) x = resize.x + (resize.w - MIN_WIN_W); w = MIN_WIN_W; }
        if (h < MIN_WIN_H) { if (resize.dir.includes('n')) y = resize.y + (resize.h - MIN_WIN_H); h = MIN_WIN_H; }
        w = Math.min(w, maxWinW());
        h = Math.min(h, maxWinH());
        x = Math.max(0, Math.min(window.innerWidth - 120, x));
        y = Math.max(0, Math.min(window.innerHeight - 60, y));

        setSizes((prev) => ({ ...prev, [resize.id]: { w: Math.round(w), h: Math.round(h) } }));
        if (resize.dir.includes('w') || resize.dir.includes('n')) {
          setPositions((prev) => ({ ...prev, [resize.id]: { x: Math.round(x), y: Math.round(y) } }));
        }
        return;
      }

      const drag = dragRef.current;
      if (!drag) return;
      setPositions((prev) => ({
        ...prev,
        [drag.id]: {
          x: Math.max(0, Math.min(window.innerWidth - 180, event.clientX - drag.dx)),
          y: Math.max(0, Math.min(window.innerHeight - 80, event.clientY - drag.dy)),
        },
      }));
    };
    const up = () => { dragRef.current = null; resizeRef.current = null; };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, []);

  const showContext = (event: ReactMouseEvent, target: { kind: ContextMenu['kind']; id?: AppId }) => {
    event.preventDefault();
    event.stopPropagation();
    setTrayPanel(null);
    setStartOpen(false);
    setContextMenu({ ...target, x: event.clientX, y: event.clientY } as ContextMenu);
  };

  const runTextCommand = (command: string) => {
    setContextMenu(null);
    document.execCommand(command);
  };

  useEffect(() => () => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
  }, []);

  useEffect(() => {
    if (openWindows.robot && !minimized.robot) {
      markDiscovered('clue:robot');
    }
  }, [openWindows.robot, minimized.robot]);

  const openApp = useCallback((id: AppId) => {
    // 电芯空了就什么都打不开，屏幕本身也点不亮
    if (isComputerDead()) {
      notify(t.pcDead);
      return;
    }
    const highPower = id === 'editor' || id === 'mines' || id === 'music';
    if (highPower && !canOperateRobot()) {
      notify(t.lowPower);
      return;
    }
    drainComputer(0.18);
    setOpenWindows((prev) => ({ ...prev, [id]: true }));
    setMinimized((prev) => ({ ...prev, [id]: false }));
    setFocused(id);
    setStartOpen(false);
    setTrayPanel(null);
  }, [notify, t.lowPower]);

  const openExplorer = useCallback((folder: ExplorerFolder) => {
    setExplorerFolder(folder);
    openApp('explorer');
  }, [openApp]);

  const openWeb = (url: string, title: string) => {
    if (!url) return;
    drainComputer(0.3);
    setWebUrl(url);
    setWebTitle(title);
    setOpenWindows((prev) => ({ ...prev, web: true }));
    setMinimized((prev) => ({ ...prev, web: false }));
    setFocused('web');
    setStartOpen(false);
    setTrayPanel(null);
  };

  const switchBrowserTab = (next: BrowserTab) => {
    setBrowserTab(next);
    setWorkIndex(null);
    setPostIndex(null);
    drainComputer(0.04);
    if (next === 'about') markDiscovered('clue:identity');
  };

  const startDrag = (event: ReactPointerEvent, id: AppId) => {
    setFocused(id);
    if (maximized[id]) return;
    const pos = positions[id];
    dragRef.current = { id, dx: event.clientX - pos.x, dy: event.clientY - pos.y };
  };

  /** 从窗口的边或角开始拖大小 */
  const startResize = (event: ReactPointerEvent, id: AppId, dir: string) => {
    if (maximized[id]) return;
    event.stopPropagation();
    event.preventDefault();
    setFocused(id);
    const size = sizes[id];
    const pos = positions[id];
    resizeRef.current = {
      id, dir,
      startX: event.clientX,
      startY: event.clientY,
      x: pos.x,
      y: pos.y,
      w: size.w,
      h: size.h,
    };
  };

  /* ---- 音乐：房间级播放器，桌面只是它的界面 ---- */
  const toggleMusic = () => {
    if (musicOn) {
      pauseMusic();
      return;
    }
    if (!canOperateRobot()) {
      notify(t.lowPower);
      return;
    }
    if (!currentTrack) {
      notify(t.musicEmpty);
      return;
    }
    drainComputer(0.3);
    playMusic();
  };

  const noteFromFeeds = (result: Awaited<ReturnType<typeof refreshFeedTracks>>) => {
    if (result.failures.length) {
      setFeedNote(t.musicFeedPartial.replace('{msg}', result.failures[0].message));
    } else if (result.tracks.length) {
      setFeedNote(t.musicFeedFound.replace('{n}', String(result.tracks.length)));
    } else {
      setFeedNote(t.musicFeedNoTracks);
    }
  };

  const submitFeed = async () => {
    const url = feedInput.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) {
      setFeedNote(t.musicFeedScheme);
      return;
    }
    setFeedBusy(true);
    setFeedNote('');
    try {
      addFeed(url);
      setFeedInput('');
      const result = await refreshFeedTracks();
      const failed = result.failures.find((failure) => failure.url === url);
      if (failed) {
        // 服务端说这个地址不可用，就别把它留在订阅列表里反复失败
        removeFeed(url);
        setFeedNote(failed.message);
        await refreshFeedTracks();
      } else {
        noteFromFeeds(result);
      }
    } catch (error) {
      setFeedNote(error instanceof Error ? error.message : t.musicFeedFail);
    } finally {
      setFeedBusy(false);
    }
  };

  const deleteFeed = async (url: string) => {
    removeFeed(url);
    setFeedNote(t.musicFeedRemoved);
    setFeedBusy(true);
    try {
      await refreshFeedTracks();
    } finally {
      setFeedBusy(false);
    }
  };

  const reloadFeeds = async () => {
    setFeedBusy(true);
    setFeedNote('');
    try {
      noteFromFeeds(await refreshFeedTracks());
    } finally {
      setFeedBusy(false);
    }
  };

  useEffect(() => {
    setMusicMuted(muted);
  }, [muted]);

  const toggleMaximize = useCallback((id: AppId) => {
    setMaximized((prev) => ({ ...prev, [id]: !prev[id] }));
    setMinimized((prev) => ({ ...prev, [id]: false }));
    setFocused(id);
  }, []);

  const minimizeApp = useCallback((id: AppId) => {
    // 音乐是房间声源，最小化或关闭窗口都不打断播放
    setMinimized((prev) => ({ ...prev, [id]: true }));
    setStartOpen(false);
    setTrayPanel(null);
  }, []);

  const closeApp = useCallback((id: AppId) => {
    setOpenWindows((prev) => ({ ...prev, [id]: false }));
    setMinimized((prev) => ({ ...prev, [id]: false }));
    setMaximized((prev) => ({ ...prev, [id]: false }));
    setFocused((current) => (
      current === id
        ? (ALL_IDS.find((item) => item !== id && openWindows[item] && !minimized[item]) ?? 'explorer')
        : current
    ));
  }, [openWindows, minimized]);

  const handleTaskApp = useCallback((id: AppId) => {
    if (!openWindows[id]) {
      openApp(id);
      return;
    }
    if (minimized[id]) {
      setMinimized((prev) => ({ ...prev, [id]: false }));
      setFocused(id);
      return;
    }
    if (focused === id) minimizeApp(id);
    else setFocused(id);
  }, [openWindows, minimized, focused, openApp, minimizeApp]);

  /* ---- 扫雷 ---- */
  const SIZE = 9;
  const MINES = 10;
  const revealFrom = (source: Cell[][], row: number, col: number): Cell[][] => {
    const next = source.map((line) => line.map((cell) => ({ ...cell })));
    const queue: Array<[number, number]> = [[row, col]];
    while (queue.length) {
      const [r, c] = queue.shift()!;
      const cell = next[r][c];
      if (cell.revealed || cell.flagged) continue;
      cell.revealed = true;
      if (cell.adjacent === 0 && !cell.mine) {
        for (let dr = -1; dr <= 1; dr += 1) {
          for (let dc = -1; dc <= 1; dc += 1) {
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE && !next[nr][nc].revealed) queue.push([nr, nc]);
          }
        }
      }
    }
    return next;
  };

  const clickCell = (row: number, col: number) => {
    if (gameState === 'won' || gameState === 'lost') return;
    if (!canOperateRobot()) {
      notify(t.lowPower);
      return;
    }
    drainComputer(0.03);
    let base = board;
    if (!base) {
      base = createBoard(SIZE, MINES, row, col);
      setBoard(base);
      setGameState('playing');
    }
    const cell = base[row][col];
    if (cell.flagged) return;
    if (cell.mine) {
      setGameState('lost');
      setBoard(base.map((line) => line.map((item) => ({ ...item, revealed: item.mine ? true : item.revealed }))));
      return;
    }
    const next = revealFrom(base, row, col);
    const safe = next.flat().filter((item) => !item.mine && item.revealed).length;
    if (safe === SIZE * SIZE - MINES) setGameState('won');
    setBoard(next);
  };

  const flagCell = (row: number, col: number) => {
    if (!board || gameState === 'won' || gameState === 'lost') return;
    drainComputer(0.02);
    setBoard((prev) => prev!.map((line, r) => line.map((cell, c) => (
      r === row && c === col && !cell.revealed ? { ...cell, flagged: !cell.flagged } : cell
    ))));
    setFlags((prev) => prev + (board[row][col].flagged ? 1 : -1));
  };

  const resetGame = () => {
    drainComputer(0.08);
    setBoard(null);
    setGameState('ready');
    setFlags(MINES);
  };

  const runHtml = () => {
    if (!canOperateRobot()) {
      notify(t.lowPower);
      return;
    }
    drainComputer(0.8);
    setPreviewHtml(htmlCode);
  };

  /** 运行当前文件：网页/静态文件预览，JS/TS 真执行，其他语言只保存并说清跑不了 */
  const runCurrent = () => {
    if (!openFiles.length) return;
    if (!canOperateRobot()) {
      notify(t.lowPower);
      return;
    }
    if (fileDef.run === 'preview') {
      if (fileDef.view === 'html') runHtml();
      else {
        drainComputer(0.3);
        setAssetPreview(codeOf(editorMode));
      }
      return;
    }
    if (fileDef.run === 'script') {
      drainComputer(1.2);
      setRobotOutput(onRunRobot(runnableCode(editorMode, codeOf(editorMode))).join('\n'));
      return;
    }
    drainComputer(0.3);
    setRobotOutput(locale === 'zh'
      ? `${fileDef.name} 已保存；这台机器没装 ${fileDef.lang} 运行环境，跑不了。`
      : `${fileDef.name} saved; no ${fileDef.lang} runtime on this machine.`);
  };

  const handleChoice = (choice: BoatChoice) => {
    applyBoatChoice(choice);
    const labels = {
      keep: locale === 'zh' ? '补给收进柜子了。' : 'Supplies put away.',
      chargeRoom: locale === 'zh' ? '配电箱回了一点电。' : 'The distribution box took some charge.',
      chargeRobot: locale === 'zh' ? 'P-9 的胸腔灯亮了一点。' : 'P-9’s chest light came up.',
    };
    notify(labels[choice]);
  };

  const copy = useMemo(() => ({
    tabs: {
      archive: locale === 'zh' ? '档案' : 'ARCHIVE',
      about: locale === 'zh' ? '关于' : 'ABOUT',
      log: locale === 'zh' ? '日志' : 'LOG',
      tools: locale === 'zh' ? '工具' : 'TOOLS',
    },
    toolsIntro: locale === 'zh'
      ? '鹿码人的 Toolkit。点开就在浏览器里处理，文件不会上传。'
      : 'LuMaRen’s Toolkit. Everything runs in the browser; files never leave it.',
    works: locale === 'zh' ? '残存作品档案' : 'Surviving work archive',
    notes: locale === 'zh' ? '压在铁架下的手稿' : 'Manuscripts under the rack',
    unit: locale === 'zh' ? '件' : 'items',
    empty: locale === 'zh' ? '档案已经读不出来了。' : 'The archive is no longer readable.',
    back: locale === 'zh' ? '回到档案' : 'Back to archive',
    visit: locale === 'zh' ? '打开线上版本' : 'Open live',
    source: locale === 'zh' ? '看源码' : 'Source',
    logIntro: locale === 'zh'
      ? '日历每天撕一页。船来过，水少下去，有人扫码关注了公众号，屋里就回一点电。'
      : 'One page torn each day. The boat comes, the water drops, and a followed account sends a little power back.',
    resources: {
      power: locale === 'zh' ? '电量' : 'Power',
      water: locale === 'zh' ? '淡水' : 'Water',
      food: locale === 'zh' ? '口粮' : 'Rations',
      boat: locale === 'zh' ? '船来访' : 'Boat visits',
      shared: locale === 'zh' ? '扫码充电' : 'QR charges',
    },
    choiceTitle: locale === 'zh' ? '船留下的额外补给' : 'The extra share from the boat',
    choiceHint: locale === 'zh' ? '一份补给，只能选一个去处。' : 'One share. One destination.',
    choices: {
      keep: locale === 'zh' ? '留给自己' : 'Keep it here',
      chargeRoom: locale === 'zh' ? '给房屋充电' : 'Charge the room',
      chargeRobot: locale === 'zh' ? '给 P-9 充电' : 'Charge P-9',
    },
    logEmpty: locale === 'zh' ? '还没有记录。明天再来看。' : 'No entries yet. Come back tomorrow.',
  }), [locale]);

  const browserBody = (
    <div className="win-browser">
      <div className="win-browser-tabs">
        {(['archive', 'about', 'log', 'tools'] as BrowserTab[]).map((tab) => (
          <button key={tab} type="button" className={browserTab === tab ? 'on' : ''} onClick={() => switchBrowserTab(tab)}>
            {copy.tabs[tab]}
          </button>
        ))}
      </div>
      <div className="win-address">
        <span className="win-address-secure" aria-hidden="true" />
        <code>file:///3088/{browserTab}{workIndex !== null ? `/${pad(workIndex + 1)}` : ''}</code>
      </div>
      <div className="win-browser-body">
        {browserTab === 'log' ? (
          <>
            <h3>{copy.logIntro}</h3>
            <dl className="room-resource-grid">
              <div><dt>{copy.resources.power}</dt><dd>{Math.round(roomState.power)}%</dd></div>
              <div><dt>{copy.resources.water}</dt><dd>{roomState.water.toFixed(1)} L</dd></div>
              <div><dt>{copy.resources.food}</dt><dd>{roomState.food}</dd></div>
              <div><dt>{copy.resources.boat}</dt><dd>{roomState.boatVisits}</dd></div>
              <div><dt>{copy.resources.shared}</dt><dd>{roomState.shared}</dd></div>
            </dl>
            {roomState.pendingChoice && (
              <div className="room-boat-choice">
                <h4>{copy.choiceTitle}</h4>
                <p>{copy.choiceHint}</p>
                <div className="room-actions">
                  {(['keep', 'chargeRoom', 'chargeRobot'] as BoatChoice[]).map((choice) => (
                    <button
                      className={`room-btn${choice === 'chargeRoom' ? ' primary' : ''}`}
                      key={choice}
                      type="button"
                      onClick={() => handleChoice(choice)}
                    >
                      {copy.choices[choice]}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {roomState.logs.length === 0 ? (
              <p className="room-panel-note">{copy.logEmpty}</p>
            ) : (
              <ul className="room-log-list">
                {roomState.logs.map((entry) => (
                  <li key={entry.id} className={`room-log-${entry.kind}`}>
                    <span>{entry.day} · {entry.title[locale]}</span>
                    <p>{entry.detail[locale]}</p>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : browserTab === 'tools' ? (
          <>
            <p className="room-panel-lead">{copy.toolsIntro}</p>
            <ul className="room-works room-works-btn">
              {TOOLKIT_TOOLS.map((tool, index) => (
                <li key={tool.id}>
                  <button
                    type="button"
                    onClick={() => { drainComputer(0.05); openWeb(toolkitUrl(tool), toolkitLabel(tool, locale)); }}
                  >
                    <span>{pad(index + 1)}</span>
                    <strong>{toolkitLabel(tool, locale)}</strong>
                    <em>{tool.href.split('/')[2]}</em>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : browserTab === 'about' ? (
          <>
            <p className="room-panel-lead">{profile.intro}</p>
            <dl className="room-meta">
              {profile.facts.map(([label, value]) => (
                <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
              ))}
            </dl>
          </>
        ) : (() => {
          const work = workIndex !== null ? works[workIndex] : null;
          const post = postIndex !== null ? posts[postIndex] : null;
          if (work) {
            const article = work.content ? parseArticle(work.content) : [];
            return (
              <>
                <button className="room-back" type="button" onClick={() => setWorkIndex(null)}>← {copy.back}</button>
                {article.length > 0 ? (
                  <div className="room-article">
                    <ArticleBlocks blocks={article} />
                  </div>
                ) : (
                  <p className="room-panel-lead">{work.description}</p>
                )}
                <ul className="room-tags">{work.tags.map((tag) => <li key={tag}>{tag}</li>)}</ul>
                {work.link || work.github ? (
                  <div className="room-actions">
                    {work.link && <button className="room-btn primary" type="button" onClick={() => openWeb(work.link!, work.title)}>{copy.visit} ↗</button>}
                    {work.github && <button className="room-btn" type="button" onClick={() => openWeb(work.github!, `${work.title} · GitHub`)}>{copy.source} ↗</button>}
                  </div>
                ) : null}
              </>
            );
          }
          if (post) {
            return (
              <>
                <button className="room-back" type="button" onClick={() => setPostIndex(null)}>← {copy.back}</button>
                <p className="room-article-meta">{post.date} · {post.readingTime}</p>
                <div className="room-article">
                  <ArticleBlocks blocks={parseArticle(post.content)} />
                </div>
              </>
            );
          }
          return (
            <>
              <p className="room-panel-lead">{copy.works} · {works.length} {copy.unit}</p>
              {works.length === 0 ? <p className="room-panel-note">{copy.empty}</p> : (
                <ul className="room-works room-works-btn">
                  {works.map((item, index) => (
                    <li key={`${item.title}-${index}`}>
                      <button type="button" onClick={() => { drainComputer(0.05); setWorkIndex(index); setPostIndex(null); }}>
                        <span>{pad(index + 1)}</span><strong>{item.title}</strong><em>{item.year}</em>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="room-panel-lead win-notes-title">{copy.notes} · {posts.length}</p>
              {posts.length === 0 ? <p className="room-panel-note">{copy.empty}</p> : (
                <ul className="room-works room-works-btn">
                  {posts.map((item, index) => (
                    <li key={`${item.title}-${index}`}>
                      <button type="button" onClick={() => { drainComputer(0.05); setPostIndex(index); setWorkIndex(null); }}>
                        <span>{pad(index + 1)}</span><strong>{item.title}</strong><em>{item.date.slice(0, 7)}</em>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="room-actions">
                <a className="room-btn" href={`mailto:${email}`}>{locale === 'zh' ? '发一封邮件' : 'Send an email'} ↗</a>
              </div>
            </>
          );
        })()}
      </div>
    </div>
  );

  const editorCode = codeOf(editorMode);
  const fileName = fileDef.name;
  const codeLines = editorCode.split('\n');

  /** 打开一个文件：已经在标签条里就只是切过去 */
  const openFile = (file: EditorMode) => {
    setOpenFiles((prev) => (prev.includes(file) ? prev : [...prev, file]));
    setEditorMode(file);
  };

  /** 关标签：关的是当前文件就把焦点挪到相邻那个；全关光就留一块空位 */
  const closeFile = (file: EditorMode) => {
    const next = openFiles.filter((item) => item !== file);
    setOpenFiles(next);
    if (file === editorMode && next.length) setEditorMode(next[next.length - 1]);
  };

  const clearEditor = () => {
    drainComputer(0.1);
    setRobotOutput('');
    setPreviewHtml(DEFAULT_HTML);
    setAssetPreview('');
    setCode(editorMode, initialForId(editorMode));
  };

  const updateCursor = (element: HTMLTextAreaElement) => {
    const before = element.value.slice(0, element.selectionStart);
    const lines = before.split('\n');
    setCursor({ line: lines.length, col: lines[lines.length - 1].length + 1 });
  };

  const pushHistory = (command: string) => {
    setTermHistory((list) => (list[0] === command ? list : [command, ...list].slice(0, 60)));
    setHistoryIndex(-1);
  };

  const browseHistory = (step: 1 | -1) => {
    if (!termHistory.length) return;
    const next = Math.min(termHistory.length - 1, Math.max(-1, historyIndex + step));
    setHistoryIndex(next);
    setTerminalInput(next === -1 ? '' : termHistory[next]);
  };

  const termContext = () => ({
    cwd: termCwd,
    unlocked: termUnlocked,
    room: { power: roomState.power, boatVisits: roomState.boatVisits, date: getRoomDate().zh },
  });

  /** 真正执行一条终端命令：手敲和 P-9 派下来的走同一条路 */
  const executeCommand = (raw: string) => {
    const command = raw.trim();
    if (!command) return;
    const promptLine: OutputLine = { text: `PS ${promptPath(termCwd)}> ${command}`, tone: 'accent' };
    // 编辑器自己的入口：run 交给上面的预览 / 脚本执行 / 源码保存
    if (command === 'run') {
      runCurrent();
      const note = fileDef.run === 'preview'
        ? 'preview ready on file:///3088'
        : fileDef.run === 'script'
          ? `${fileDef.name} queued`
          : `${fileDef.name} saved (no ${fileDef.lang} runtime)`;
      setTerminalLines((lines) => [...lines, promptLine, { text: note, tone: 'ok' as const }].slice(-160));
      pushHistory(command);
      return;
    }
    const result = runCommand(command, termContext());
    if (result.clear) {
      setTerminalLines([]);
    } else {
      setTerminalLines((lines) => [...lines, promptLine, ...result.lines].slice(-160));
    }
    if (result.cwd) setTermCwd(result.cwd);
    if (result.unlocked) setTermUnlocked(true);
    pushHistory(command);
  };

  const runTerminal = () => {
    executeCommand(terminalInput);
    setTerminalInput('');
  };

  useEffect(() => {
    const el = termScrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [terminalLines]);

  const editorBody = (
    <div className="vscode">
      <div className="vscode-workbench">
        <aside className="vscode-activity">
          <button type="button" className="on" aria-label="Explorer">▤</button>
          <button type="button" aria-label="Search">⌕</button>
          <button type="button" aria-label="Source Control">⑂</button>
          <button type="button" aria-label="Run and Debug">▷</button>
          <button type="button" aria-label="Extensions">⊞</button>
        </aside>

        <aside className="vscode-sidebar">
          <div className="vscode-side-title">EXPLORER</div>
          <div className="vscode-tree-root">3088</div>
          <div className="vscode-tree">
            {PROGRAM_FILE_NAMES.map((name) => {
              const def = PROGRAM_FILES[name];
              return (
                <button key={def.id} type="button" className={editorMode === def.id ? 'on' : ''} onClick={() => openFile(def.id)}>
                  <i>{def.badge}</i>{name}
                </button>
              );
            })}
          </div>
          <div className="vscode-side-title">OUTLINE</div>
          <div className="vscode-outline">{fileDef.name} · {fileDef.lang}</div>
        </aside>

        <div className="vscode-main">
          <div className="vscode-tabs">
            {openFiles.map((file) => (
              <button key={file} type="button" className={editorMode === file ? 'on' : ''} onClick={() => setEditorMode(file)}>
                <i>{FILE_BY_ID[file]?.badge ?? '·'}</i>
                {FILE_BY_ID[file]?.name ?? file}
                <span
                  role="button"
                  tabIndex={0}
                  aria-label={t.closeFile}
                  title={t.closeFile}
                  onClick={(event) => { event.stopPropagation(); closeFile(file); }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      event.stopPropagation();
                      closeFile(file);
                    }
                  }}
                >×</span>
              </button>
            ))}
            <div className="vscode-tab-actions">
              <button type="button" onClick={clearEditor}>{t.clear}</button>
              <button type="button" className="primary" onClick={runCurrent} disabled={!openFiles.length}>▷ {t.run}</button>
            </div>
          </div>

          <div className="vscode-breadcrumb">3088 <span>›</span> {openFiles.length ? fileName : '—'}</div>

          {openFiles.length === 0 ? (
            <div className="vscode-empty">
              <p>{t.noFileOpen}</p>
              <div className="vscode-empty-actions">
                {PROGRAM_FILE_NAMES.slice(0, 4).map((name) => (
                  <button key={name} type="button" onClick={() => openFile(PROGRAM_FILES[name].id)}>
                    <i>{PROGRAM_FILES[name].badge}</i>{name}
                  </button>
                ))}
              </div>
            </div>
          ) : (
          <div className="vscode-editor-split">
            <div className="vscode-editor">
              <div className="vscode-gutter" ref={gutterRef} aria-hidden="true">
                {codeLines.map((_, index) => <span key={index}>{index + 1}</span>)}
              </div>
              <textarea
                spellCheck={false}
                aria-label={t.source}
                value={editorCode}
                onChange={(event) => {
                  setCode(editorMode, event.target.value);
                  updateCursor(event.currentTarget);
                }}
                onSelect={(event) => updateCursor(event.currentTarget)}
                onKeyUp={(event) => updateCursor(event.currentTarget)}
                onScroll={(event) => { if (gutterRef.current) gutterRef.current.scrollTop = event.currentTarget.scrollTop; }}
                onContextMenu={(event) => showContext(event, { kind: 'text' })}
              />
              <div className="vscode-minimap" aria-hidden="true">
                {codeLines.map((line, index) => <i key={index} style={{ width: `${Math.min(92, 14 + line.length * 1.3)}%` }} />)}
              </div>
            </div>
            <div className="vscode-preview">
              <div className="vscode-pane-head">{fileDef.run === 'preview' ? t.preview : t.output}</div>
              {fileDef.view === 'html' ? (
                <iframe title="preview" sandbox="allow-scripts" srcDoc={previewHtml} />
              ) : fileDef.view === 'css' ? (
                <iframe
                  title="preview"
                  sandbox="allow-scripts"
                  srcDoc={`<!doctype html><html><head><style>${(assetPreview || codeOf('css')).replace(/<\/style/gi, '<\\/style')}</style></head><body><h3>3088</h3><p>Sector 07 — style preview</p><button>sample button</button></body></html>`}
                />
              ) : fileDef.view === 'json' ? (
                <pre className="json-view">{(() => {
                  const raw = assetPreview || codeOf('json');
                  try { return JSON.stringify(JSON.parse(raw), null, 2); } catch { return raw; }
                })()}</pre>
              ) : fileDef.view === 'md' ? (
                <div className="md-view"><ChatMarkdown text={assetPreview || codeOf('md')} locale={locale} /></div>
              ) : (
                <pre>{robotOutput || '// output will appear here'}</pre>
              )}
            </div>
          </div>
          )}

        </div>
      </div>
      <div className="vscode-status">
        <span>⑂ main*</span>
        <span>⊗ 0 &nbsp; ⚠ 0</span>
        <span className="spacer" />
        <span>Ln {cursor.line}, Col {cursor.col}</span>
        <span>UTF-8</span>
        <span>{fileDef.lang}</span>
        <span>3088</span>
      </div>
    </div>
  );

  /** 终端是桌面上的独立应用，不再塞在 vscode 的面板里 */
  const terminalBody = (
    <div className="ps-shell">
      <div className="ps-bar">
        <span className="ps-bar-icon">PS</span>
        <span>Windows PowerShell</span>
        <span className="ps-bar-hint">{locale === 'zh' ? '本地会话' : 'Local session'}</span>
      </div>
      <div className="ps-scroll" ref={termScrollRef} onClick={() => psInputRef.current?.focus()}>
        <p className="ps-line dim">Windows PowerShell 5.1 · Sector07 build 3088</p>
        <p className="ps-line dim">{locale === 'zh'
          ? '输入 Get-Help 查看命令。↑ ↓ 翻历史，Tab 补全。'
          : 'Type Get-Help for commands. Use Up/Down for history, Tab to complete.'}</p>
        {terminalLines.map((line, index) => (
          <p key={index} className={`ps-line ${line.tone ?? 'plain'}`}>{line.text}</p>
        ))}
      </div>
      <label className="ps-input">
        <span>PS {promptPath(termCwd)}&gt;</span>
        <input
          ref={psInputRef}
          value={terminalInput}
          onChange={(event) => setTerminalInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') runTerminal();
            else if (event.key === 'ArrowUp') { event.preventDefault(); browseHistory(1); }
            else if (event.key === 'ArrowDown') { event.preventDefault(); browseHistory(-1); }
            else if (event.key === 'Tab') {
              event.preventDefault();
              const next = completeTerminal(terminalInput, termContext());
              if (next) setTerminalInput(next);
            }
          }}
          placeholder={locale === 'zh' ? '输入命令' : 'Type a command'}
          aria-label="terminal"
          spellCheck={false}
          autoComplete="off"
        />
      </label>
    </div>
  );

  // 切到终端窗口时把光标放回输入框，像真的控制台一样直接就能敲
  useEffect(() => {
    if (openWindows.terminal && !minimized.terminal && focused === 'terminal') psInputRef.current?.focus();
  }, [openWindows.terminal, minimized.terminal, focused]);

  const minesBody = (
    <div className="win-mines">
      <div className="win-mines-bar">
        <span>{t.minesLeft}: {Math.max(0, MINES - flags)}</span>
        <button type="button" onClick={resetGame}>{t.newGame}</button>
      </div>
      <div className="win-mines-grid" style={{ gridTemplateColumns: `repeat(${SIZE}, 1fr)` }}>
        {(board ?? Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => ({ mine: false, revealed: false, flagged: false, adjacent: 0 })))).flatMap((line, row) =>
          line.map((cell, col) => (
            <button
              key={`${row}-${col}`}
              type="button"
              className={`${cell.revealed ? 'open' : ''}${cell.flagged ? ' flag' : ''}${cell.revealed && cell.mine ? ' boom' : ''} n${cell.adjacent}`}
              onClick={() => clickCell(row, col)}
              onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); flagCell(row, col); }}
            >
              {cell.flagged ? '⚑' : cell.revealed ? (cell.mine ? '×' : cell.adjacent || '') : ''}
            </button>
          )),
        )}
      </div>
      <p className="win-mines-status">
        {gameState === 'won' ? t.won : gameState === 'lost' ? t.lost : `${t.flags}: ${flags}`}
      </p>
    </div>
  );

  const seekTo = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!audioDuration) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    seekMusic(ratio * audioDuration);
  };

  const selectTrack = (index: number) => {
    if (index === trackIndex) {
      togglePlayback();
      return;
    }
    if (!canOperateRobot()) {
      notify(t.lowPower);
      return;
    }
    if (!musicOn) drainComputer(0.3);
    playMusic(index);
  };

  const musicBody = (
    <div className="win-music">
      <div className="win-music-head">
        <div className="win-music-cover" data-playing={musicOn ? 'true' : 'false'}>
          <span>3088</span>
        </div>
        <div className="win-music-info">
          <span className="win-music-label">{t.musicNowPlaying}</span>
          <h3>{currentTrack?.title ?? t.musicEmpty}</h3>
          <p>{currentTrack?.artist ?? t.musicUnknownArtist}</p>
          <div
            className="win-music-progress"
            data-ready={audioDuration > 0 ? 'true' : 'false'}
            role="slider"
            tabIndex={0}
            aria-label="seek"
            aria-valuemin={0}
            aria-valuemax={Math.round(audioDuration)}
            aria-valuenow={Math.round(audioTime)}
            onClick={seekTo}
          >
            <i style={{ width: `${audioDuration ? (audioTime / audioDuration) * 100 : 0}%` }} />
          </div>
          <div className="win-music-time">
            <span>{formatAudioTime(audioTime)}</span><span>{formatAudioTime(audioDuration)}</span>
          </div>
          <div className="win-music-controls">
            <button type="button" aria-label="previous" onClick={() => prevTrack()}>◀</button>
            <button type="button" className="primary" onClick={toggleMusic}>{musicOn ? t.pause : t.play}</button>
            <button type="button" aria-label="next" onClick={() => nextTrack()}>▶</button>
            <div className="win-music-volume">
              <button
                type="button"
                className="win-music-vol-btn"
                aria-label={t.volume}
                title={t.volume}
                onClick={() => setMusicVolume(music.volume > 0 ? 0 : 0.7)}
              >
                {music.volume === 0 ? '🔇' : music.volume < 0.45 ? '🔉' : '🔊'}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={Math.round(music.volume * 100)}
                aria-label={t.volume}
                style={{ '--vol': `${Math.round(music.volume * 100)}%` } as CSSProperties}
                onChange={(event) => setMusicVolume(Number(event.target.value) / 100)}
              />
              <span>{Math.round(music.volume * 100)}%</span>
            </div>
          </div>
        </div>
      </div>
      <div className="win-music-list">
        <div className="win-music-list-head">
          <span>{t.musicPlaylist}</span>
          <span className="win-music-head-actions">
            <button type="button" onClick={() => setShowFeeds((value) => !value)}>
              {t.musicFeeds}{feeds.length ? ` ${feeds.length}` : ''}
            </button>
            <em>{tracks.length}</em>
          </span>
        </div>
        {showFeeds && (
          <div className="win-music-feeds">
            <div className="win-music-feed-add">
              <input
                type="url"
                value={feedInput}
                placeholder={t.musicFeedPlaceholder}
                aria-label={t.musicFeeds}
                onChange={(event) => setFeedInput(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') void submitFeed(); }}
              />
              <button type="button" disabled={feedBusy || !feedInput.trim()} onClick={() => void submitFeed()}>
                {feedBusy ? t.musicFeedBusy : t.musicFeedAdd}
              </button>
            </div>
            {feeds.length ? (
              <ul className="win-music-feed-list">
                {feeds.map((feed) => (
                  <li key={feed.url}>
                    <span title={feed.url}>{feed.title || feed.url}</span>
                    <button type="button" onClick={() => void deleteFeed(feed.url)}>{t.musicFeedRemove}</button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="win-music-feed-tip">{t.musicFeedTip}</p>
            )}
            <div className="win-music-feed-foot">
              {feeds.length ? (
                <button type="button" disabled={feedBusy} onClick={() => void reloadFeeds()}>{t.musicFeedRefresh}</button>
              ) : <span />}
              {feedNote && <span className="win-music-feed-note">{feedNote}</span>}
            </div>
          </div>
        )}
        {tracks.length === 0 ? (
          <div className="win-music-empty">{t.musicEmpty}</div>
        ) : (
          <ol>
            {tracks.map((track, index) => {
              const active = index === trackIndex;
              return (
                <li key={track.src}>
                  <button type="button" className={active ? 'on' : ''} onClick={() => selectTrack(index)}>
                    <span className="win-music-num">
                      {active && musicOn ? <i className="win-music-eq"><b /><b /><b /></i> : pad(index + 1)}
                    </span>
                    <span className="win-music-meta">
                      <strong>{track.title}</strong>
                      <em>{track.artist ?? t.musicUnknownArtist}{track.feed ? ` · ${track.feed}` : ''}</em>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );

  const webBody = (
    <div className="win-browser">
      <div className="win-browser-tabs"><button type="button" className="on">{webTitle || t.web}</button></div>
      <div className="win-address">
        <span className="win-address-secure" aria-hidden="true" />
        <code>{webUrl}</code>
      </div>
      <div className="win-web-frame">
        {webUrl ? (
          <iframe src={webUrl} title={webTitle || t.web} sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerPolicy="no-referrer" />
        ) : null}
        <p className="win-web-note">{t.webNote}</p>
      </div>
    </div>
  );

  const folderLabels: Record<ExplorerFolder, string> = {
    home: t.folderHome, music: t.folderMusic, photos: t.folderPhotos, archive: t.folderArchive, log: t.folderLog, recycle: t.folderRecycle,
  };
  const openBrowserTab = (tab: BrowserTab) => {
    setBrowserTab(tab);
    setWorkIndex(null);
    setPostIndex(null);
    drainComputer(0.04);
    openApp('browser');
  };
  const explorerBody = (
    <div className="win-explorer">
      <aside className="win-explorer-side">
        <strong>{t.pc}</strong>
        {(['home', 'music', 'photos', 'archive', 'log', 'recycle'] as ExplorerFolder[]).map((folder) => (
          <button
            key={folder}
            type="button"
            className={explorerFolder === folder ? 'on' : ''}
            onClick={() => { drainComputer(0.02); setExplorerFolder(folder); }}
          >
            <i className={`folder-glyph ${folder}`}>{folder === 'music' ? '♪' : folder === 'photos' ? '▧' : folder === 'recycle' ? '▤' : folder === 'log' ? '≡' : folder === 'archive' ? '▣' : '⌂'}</i>
            <span>{folderLabels[folder]}</span>
          </button>
        ))}
      </aside>
      <div className="win-explorer-main">
        <div className="win-explorer-bar">
          <span>{folderLabels[explorerFolder]}</span>
          <code>file:///3088/{explorerFolder}</code>
        </div>
        <div className="win-explorer-grid">
          {explorerFolder === 'home' ? (
            <>
              <button type="button" onClick={() => openExplorer('music')}><i className="folder-glyph music">♪</i><span>{t.folderMusic}</span></button>
              <button type="button" onClick={() => openExplorer('photos')}><i className="folder-glyph photos">▧</i><span>{t.folderPhotos}</span></button>
              <button type="button" onClick={() => openBrowserTab('archive')}><i className="folder-glyph archive">▣</i><span>{t.folderArchive}</span></button>
              <button type="button" onClick={() => openBrowserTab('log')}><i className="folder-glyph log">≡</i><span>{t.folderLog}</span></button>
              <button type="button" onClick={() => openBrowserTab('tools')}><i className="folder-glyph tools">✦</i><span>{t.folderTools}</span></button>
              <button type="button" onClick={() => openExplorer('recycle')}><i className="folder-glyph recycle">▤</i><span>{t.folderRecycle}</span></button>
            </>
          ) : explorerFolder === 'music' ? (
            <button type="button" onClick={() => openApp('music')}><i className="folder-glyph music">♪</i><span>{t.folderMusic}</span></button>
          ) : explorerFolder === 'photos' ? (
            <div className="win-photo-folder">
              <img className="win-photo-preview" src="/room/photo-family-thumb.jpg" alt={t.photoAlt} />
              <div className="win-photo-info">
                <strong>{t.photoName}</strong>
                <code>{t.photoSize}</code>
              </div>
              <div className="win-photo-actions">
                <a className="win-photo-btn primary" href="/room/photo-family.png" download="group_01.png">{t.photoDownload}</a>
              </div>
            </div>
          ) : explorerFolder === 'archive' ? (
            <button type="button" onClick={() => openBrowserTab('archive')}><i className="folder-glyph archive">▣</i><span>{t.folderArchive}</span></button>
          ) : explorerFolder === 'log' ? (
            <button type="button" onClick={() => openBrowserTab('log')}><i className="folder-glyph log">≡</i><span>{t.folderLog}</span></button>
          ) : (
            <p className="win-explorer-empty">{t.emptyRecycle}</p>
          )}
        </div>
      </div>
    </div>
  );

  const infoBody = (id: InfoAppId) => {
    const info = appInfoText[locale][id];
    return (
      <div className="win-info">
        <div className="win-info-hero">
          <AppGlyph name={id} />
          <div>
            <h2>{t[id]}</h2>
            <p>{info.subtitle}</p>
          </div>
        </div>
        {info.body && <p className="win-info-lead">{info.body}</p>}
        {info.facts.length > 0 && (
          <dl className="win-info-facts">
            {info.facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        )}
        <div className="room-actions">
          <button
            className="room-btn primary"
            type="button"
            onClick={() => {
              if (id === 'robot') {
                if (!canOperateRobot() || !roomState.robotOn) {
                  notify(t.lowPower);
                  return;
                }
                onClose();
                window.dispatchEvent(new CustomEvent('luma:chat-open', { detail: { persona: 'robot' } }));
              } else {
                drainComputer(0.04);
                notify(t.appMissing);
              }
            }}
          >
            {id === 'robot' ? t.openRobotChat : t.run}
          </button>
          <button className="room-btn" type="button" onClick={() => notify(t.contextProperties)}>{t.contextProperties}</button>
        </div>
      </div>
    );
  };

  const appTitles: Record<AppId, string> = {
    explorer: t.explorer,
    browser: `${t.browser} — ${brand}`,
    editor: t.editor,
    terminal: t.terminal,
    cocos: t.cocos,
    trae: t.trae,
    codex: t.codex,
    robot: t.robot,
    mines: t.mines,
    music: t.music,
    web: webTitle || t.web,
  };
  const bodies: Record<AppId, ReactNode> = {
    explorer: explorerBody, browser: browserBody, editor: editorBody, terminal: terminalBody,
    cocos: infoBody('cocos'), trae: infoBody('trae'), codex: infoBody('codex'), robot: infoBody('robot'),
    mines: minesBody, music: musicBody, web: webBody,
  };
  const appIcons: Record<AppId, ReactNode> = {
    explorer: <AppGlyph name="explorer" />,
    browser: <AppGlyph name="browser" />,
    editor: <AppGlyph name="editor" />,
    terminal: <AppGlyph name="terminal" />,
    cocos: <AppGlyph name="cocos" />,
    trae: <AppGlyph name="trae" />,
    codex: <AppGlyph name="codex" />,
    robot: <AppGlyph name="robot" />,
    mines: <AppGlyph name="mines" />,
    music: <AppGlyph name="music" />,
    web: <AppGlyph name="web" />,
  };

  const renderContextMenu = () => {
    if (!contextMenu) return null;
    const close = () => setContextMenu(null);
    const items: Array<{ label: string; glyph: string; action: () => void; danger?: boolean }> = [];

    if (contextMenu.kind === 'desktop') {
      items.push(
        { label: t.contextView, glyph: '▣', action: () => notify(t.contextView) },
        { label: t.contextRefresh, glyph: '↻', action: () => notify(t.refreshed) },
        { label: t.contextNew, glyph: '＋', action: () => { setEditorMode('html'); openApp('editor'); } },
        { label: t.contextTerminal, glyph: '⌘', action: () => openApp('terminal') },
        { label: t.contextPersonalize, glyph: '⚙', action: () => setTrayPanel('quick') },
      );
    } else if (contextMenu.kind === 'icon') {
      items.push(
        { label: t.contextOpen, glyph: '▣', action: () => openApp(contextMenu.id) },
        { label: t.contextProperties, glyph: 'i', action: () => notify(`${appTitles[contextMenu.id]} · ${t.contextProperties}`) },
      );
    } else if (contextMenu.kind === 'window') {
      items.push(
        {
          label: maximized[contextMenu.id] ? t.restore : t.maximize,
          glyph: maximized[contextMenu.id] ? '❐' : '□',
          action: () => toggleMaximize(contextMenu.id),
        },
        { label: t.minimize, glyph: '—', action: () => minimizeApp(contextMenu.id) },
        { label: t.closeWindow, glyph: '×', action: () => closeApp(contextMenu.id), danger: true },
      );
    } else if (contextMenu.kind === 'taskbar') {
      items.push(
        { label: t.contextTaskManager, glyph: '▤', action: () => notify(t.contextTaskManager) },
        { label: t.contextTaskSettings, glyph: '⚙', action: () => setTrayPanel('quick') },
      );
    } else if (contextMenu.kind === 'taskapp') {
      const id = contextMenu.id;
      const isOpen = openWindows[id];
      items.push({
        label: isOpen && !minimized[id] ? t.minimize : t.contextOpen,
        glyph: isOpen && !minimized[id] ? '—' : '▣',
        action: () => handleTaskApp(id),
      });
      if (isOpen) {
        items.push({ label: t.closeWindow, glyph: '×', action: () => closeApp(id), danger: true });
      }
      items.push({ label: t.contextProperties, glyph: 'i', action: () => notify(`${appTitles[id]} · ${t.contextProperties}`) });
    } else {
      items.push(
        { label: t.contextUndo, glyph: '↶', action: () => runTextCommand('undo') },
        { label: t.contextCopy, glyph: '⧉', action: () => runTextCommand('copy') },
        { label: t.contextPaste, glyph: '⎘', action: () => runTextCommand('paste') },
        { label: t.contextSelectAll, glyph: '☐', action: () => runTextCommand('selectAll') },
      );
    }

    const anchoredToTaskbar = contextMenu.kind === 'taskbar' || contextMenu.kind === 'taskapp';
    const menuHeight = items.length * 34 + 12;
    const menuTop = anchoredToTaskbar
      ? Math.max(8, window.innerHeight - 60 - menuHeight)
      : Math.min(contextMenu.y, window.innerHeight - menuHeight - 12);

    return (
      <div
        className={`win-context${anchoredToTaskbar ? ' taskbar' : ''}`}
        style={{
          left: Math.min(contextMenu.x, window.innerWidth - 220),
          ...(anchoredToTaskbar ? { bottom: 52 } : { top: menuTop }),
        }}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
      >
        {items.map((item, index) => (
          <button key={`${item.label}-${index}`} type="button" className={item.danger ? 'danger' : ''} onClick={() => { item.action(); close(); }}>
            <i>{item.glyph}</i><span>{item.label}</span>
          </button>
        ))}
      </div>
    );
  };

  /* ---- P-9 从对话里操作这台电脑：开应用、放歌、跑命令、写程序并运行 ---- */
  const pcHandlerRef = useRef<(command: PcCommand) => void>(() => {});
  pcHandlerRef.current = (command) => {
    switch (command.type) {
      case 'pc.open': {
        // 外部网页浏览器没有地址就是一片白，指到档案浏览器更合理
        const id = (command.app === 'web' ? 'browser' : command.app) as AppId;
        if (!ALL_IDS.includes(id)) {
          notify(t.pcNoApp);
          return;
        }
        openApp(id);
        break;
      }
      case 'pc.close': {
        const id = command.app as AppId;
        if (!ALL_IDS.includes(id)) {
          notify(t.pcNoApp);
          return;
        }
        closeApp(id);
        break;
      }
      case 'pc.music': {
        if (command.action === 'pause') { pauseMusic(); break; }
        if (command.action === 'next') { nextTrack(); break; }
        if (command.action === 'prev') { prevTrack(); break; }
        if (!canOperateRobot()) { notify(t.lowPower); break; }
        if (!tracks.length) { notify(t.musicEmpty); break; }
        if (command.action === 'select') {
          const index = Math.max(0, Math.floor(Number(command.track ?? 1) - 1));
          if (index >= tracks.length) { notify(t.musicEmpty); break; }
          drainComputer(0.2);
          playMusic(index);
          break;
        }
        // play / toggle
        if (musicOn) { pauseMusic(); break; }
        if (!currentTrack) { notify(t.musicEmpty); break; }
        drainComputer(0.3);
        playMusic();
        break;
      }
      case 'pc.volume': {
        const level = Math.max(0, Math.min(100, Math.round(Number(command.level) || 0)));
        setMusicVolume(level / 100);
        notify(`${t.volume} ${level}%`);
        break;
      }
      case 'pc.shutdown':
        onClose();
        break;
      case 'pc.terminal':
        // P-9 派的命令落在独立的终端窗口里，用户点开电脑就能看见
        openApp('terminal');
        executeCommand(command.command);
        break;
      case 'pc.openTool': {
        const entry = findToolkitEntry(command.tool);
        if (!entry) { notify(t.pcNoApp); break; }
        openWeb(toolkitUrl(entry), toolkitLabel(entry, locale));
        break;
      }
      case 'pc.write': {
        if (!canOperateRobot()) { notify(t.lowPower); return; }
        const name = normalizeProgramFile(command.file);
        if (!name) { notify(t.pcNoApp); return; }
        const def = PROGRAM_FILES[name];
        const code = command.code;
        setCode(def.id, code);
        openFile(def.id);
        // 第一次写成这个文件算一件作品；之后重写不重复计数
        recordWork(`program:${name}`, {
          zh: `在电脑上写好了 ${name}。`,
          en: `Wrote ${name} on the computer.`,
        });
        if (def.run === 'preview') {
          if (def.view === 'html') setPreviewHtml(code);
          else setAssetPreview(code);
          notify(t.pcRanPage);
        } else if (def.run === 'script') {
          if (command.run === false) {
            setRobotOutput(locale === 'zh' ? '写好了，还没运行。' : 'Written, not run yet.');
          } else {
            setRobotOutput(onRunRobot(runnableCode(def.id, code)).join('\n'));
            notify(t.pcRanScript);
          }
        } else if (def.run === 'source') {
          setRobotOutput(locale === 'zh'
            ? `${name} 已保存；这台机器没装 ${def.lang} 运行环境。`
            : `${name} saved; no ${def.lang} runtime on this machine.`);
          notify(t.pcRanScript);
        }
        drainComputer(0.8);
        openApp('editor');
        break;
      }
      case 'pc.note':
        notify(command.text);
        break;
    }
  };
  useEffect(() => subscribePcCommands((command) => pcHandlerRef.current(command)), []);

  const renderWindow = (id: AppId) => {
    const pos = positions[id];
    const size = sizes[id];
    const rect = maximized[id]
      ? { left: 0, top: 0, width: '100vw', height: 'calc(100vh - 52px)', zIndex: 8 }
      : { left: pos.x, top: pos.y, width: size.w, height: size.h, zIndex: focused === id ? 7 : 3 };
    return (
      <section
        key={id}
        className={`win-window${focused === id ? ' focused' : ''}${maximized[id] ? ' maximized' : ''}`}
        style={rect}
        onPointerDown={() => setFocused(id)}
        onContextMenu={(event) => showContext(event, { kind: 'window', id })}
      >
        <header className="win-title" onPointerDown={(event) => startDrag(event, id)} onDoubleClick={() => toggleMaximize(id)}>
          <span className="win-title-icon">{appIcons[id]}</span>
          <span className="win-title-text">{appTitles[id]}</span>
          <div className="win-title-actions">
            <button type="button" aria-label={t.minimize} onClick={() => minimizeApp(id)}>—</button>
            <button type="button" aria-label={maximized[id] ? t.restore : t.maximize} onClick={() => toggleMaximize(id)}>{maximized[id] ? '❐' : '□'}</button>
            <button type="button" aria-label={t.closeWindow} onClick={() => closeApp(id)}>×</button>
          </div>
        </header>
        <div className="win-body">{bodies[id]}</div>
        {!maximized[id] && RESIZE_DIRS.map((dir) => (
          <span
            key={dir}
            className={`win-resize ${dir}`}
            onPointerDown={(event) => startResize(event, id, dir)}
            onDoubleClick={() => setSizes((prev) => ({ ...prev, [id]: { w: WINDOW_W[id], h: WINDOW_H[id] } }))}
            aria-hidden="true"
          />
        ))}
      </section>
    );
  };

  return (
    <div
      className={`win-os${hidden ? ' win-os-hidden' : ''}`}
      onContextMenu={(event) => showContext(event, { kind: 'desktop' })}
      onPointerDown={(event) => {
        if (!(event.target as HTMLElement).closest('.win-context')) setContextMenu(null);
      }}
    >
      <div
        className="win-wallpaper"
        style={{ filter: `brightness(${brightness})` }}
        onClick={() => { setStartOpen(false); setTrayPanel(null); }}
        aria-hidden="true"
      >
        <span>3088</span>
      </div>

      <div className="win-icons">
        <button type="button" onClick={() => openExplorer('home')} onContextMenu={(event) => showContext(event, { kind: 'icon', id: 'explorer' })}>
          <i><AppGlyph name="pc" /></i><span>{t.pc}</span>
        </button>
        {DESKTOP_IDS.filter((id) => id !== 'explorer').map((id) => (
          <button
            key={id}
            type="button"
            data-app-id={id}
            onClick={() => openApp(id)}
            onContextMenu={(event) => showContext(event, { kind: 'icon', id })}
          >
            <i>{appIcons[id]}</i>
            <span>{appTitles[id].split(' — ')[0]}</span>
          </button>
        ))}
        <button type="button" onClick={() => openExplorer('recycle')} onContextMenu={(event) => showContext(event, { kind: 'icon', id: 'explorer' })}>
          <i><AppGlyph name="recycle" /></i><span>{t.recycle}</span>
        </button>
      </div>

      {ALL_IDS.filter((id) => openWindows[id] && !minimized[id]).map((id) => renderWindow(id))}

      {trayPanel === 'quick' && (
        <div className="win-quick">
          <div className="quick-toggles">
            {([
              ['airplane', t.airplane, link.airplane],
              ['powerSave', t.powerSave, quickToggles.powerSave],
              // 飞行模式一开，蓝牙跟着断
              ['bluetooth', t.bluetooth, link.bluetooth && !link.airplane],
              ['project', t.project, false],
            ] as Array<[string, string, boolean]>).map(([key, label, on]) => (
              <button
                key={key}
                type="button"
                className={on ? 'on' : ''}
                onClick={() => {
                  if (key === 'project') { notify(t.allSettings); return; }
                  if (key === 'airplane') { setAirplane(!link.airplane); return; }
                  if (key === 'bluetooth') { setBluetooth(!link.bluetooth); return; }
                  setQuickToggles((prev) => ({ ...prev, powerSave: !prev.powerSave }));
                }}
              >
                <i />{label}
              </button>
            ))}
          </div>
          {/* P-9 是通过蓝牙连过来的，链路状态放在这里，断了自己能看见 */}
          <div className={`quick-link${linked ? ' on' : ''}`}>
            <span className="quick-link-dot" />
            <span>{linked ? t.linkOn : t.linkOff}</span>
          </div>
          <div className="quick-sliders">
            <label>
              <span>{t.brightness}</span>
              <input type="range" min="0.6" max="1.2" step="0.05" value={brightness} onChange={(event) => setBrightness(Number(event.target.value))} />
            </label>
            <label>
              <span>{t.volume}</span>
              <input type="range" min="0" max="1" step="0.05" value={music.volume} onChange={(event) => setMusicVolume(Number(event.target.value))} />
            </label>
          </div>
          <div className="quick-foot">
            <span className={computerPower <= 15 ? 'low' : ''}><TrayGlyph type="power" />{Math.round(computerPower)}%</span>
            <button type="button" onClick={() => notify(t.allSettings)}>{t.allSettings}</button>
          </div>
        </div>
      )}

      {trayPanel === 'notice' && (
        <div className="win-notice">
          <strong>{t.notice}</strong>
          <div className="notice-item">
            <b>P-9</b>
            <p>{locale === 'zh' ? '我在。电量只剩这些，省着点用。' : 'I am here. Power is low. Use it carefully.'}</p>
          </div>
          <div className="notice-item">
            <b>{copy.resources.power}</b>
            <p>{Math.round(roomState.power)}% · {copy.resources.boat} {roomState.boatVisits}</p>
          </div>
          <p className="notice-empty">{t.noNotice}</p>
        </div>
      )}

      {startOpen && (
        <div className="win-start-menu">
          <div className="win-start-user">
            <i>P9</i>
            <span>{brand}</span>
            <small>{locale === 'zh' ? '本地账户' : 'Local account'}</small>
          </div>
          <label className="win-search">
            <SearchGlyph />
            <input placeholder={t.search} readOnly />
          </label>
          <strong>{t.pinned}</strong>
          <div className="win-pinned">
            {DESKTOP_IDS.map((id) => (
              <button key={id} type="button" onClick={() => openApp(id)}>
                <i>{appIcons[id]}</i><span>{appTitles[id].split(' — ')[0]}</span>
              </button>
            ))}
          </div>
          <div className="win-start-bottom">
            <button type="button" onClick={() => { setTrayPanel('quick'); setStartOpen(false); }}>⚙ {t.allSettings}</button>
            <button type="button" className="danger" onClick={onClose}>⏻ {t.shutdown}</button>
          </div>
        </div>
      )}

      {toast && <div className="win-toast">{toast}</div>}
      {renderContextMenu()}

      <div className="win-taskbar" onContextMenu={(event) => showContext(event, { kind: 'taskbar' })}>
        <div className="win-taskbar-left">
          <button type="button" className={`win-start${startOpen ? ' on' : ''}`} aria-label={t.start} onClick={() => { setStartOpen((value) => !value); setTrayPanel(null); }}>
            <i><b /><b /><b /><b /></i>
          </button>
          <button type="button" className="win-task-search" onClick={() => { setStartOpen(true); setTrayPanel(null); }}>
            <SearchGlyph large /><span>{t.searchShort}</span>
          </button>
        </div>
        <div className="win-task-apps">
          {ALL_IDS.filter((id) => id !== 'web' || openWindows.web).map((id) => (
            <button
              key={id}
              type="button"
              className={`win-task-app${openWindows[id] && !minimized[id] && focused === id ? ' on' : ''}${minimized[id] ? ' minimized' : ''}`}
              aria-label={appTitles[id]}
              onClick={() => handleTaskApp(id)}
              onContextMenu={(event) => showContext(event, { kind: 'taskapp', id })}
            >
              {appIcons[id]}
            </button>
          ))}
        </div>
        <div className="win-tray">
          <button type="button" className="win-tray-icon" aria-label={t.wifi} onClick={() => setTrayPanel((panel) => panel === 'quick' ? null : 'quick')}><TrayGlyph type="wifi" /></button>
          <button type="button" className="win-tray-icon" aria-label={t.volume} onClick={() => setTrayPanel((panel) => panel === 'quick' ? null : 'quick')}><TrayGlyph type="volume" /></button>
          <span className={`win-tray-power${computerPower <= 15 ? ' low' : ''}`} title={t.pcBattery}><TrayGlyph type="power" />{Math.round(computerPower)}%</span>
          <button type="button" className="win-tray-clock" onClick={() => setTrayPanel((panel) => panel === 'quick' ? null : 'quick')}>
            <span>{clock.time}</span><small>{clock.key}</small>
          </button>
          <button type="button" className="win-tray-icon" aria-label={t.notice} onClick={() => setTrayPanel((panel) => panel === 'notice' ? null : 'notice')}><TrayGlyph type="bell" /></button>
        </div>
      </div>
    </div>
  );
}
