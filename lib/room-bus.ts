'use client';

/**
 * 房间中控指令：终端、AI 对话、未来的自动化都通过同一个总线驱动场景。
 *
 * 分两类：
 * - `robot.*` / `room.*` / `breaker.*`：屋子本身（灯、机器人动作）
 * - `pc.*`：房间里那台电脑（开应用、放歌、跑命令、写程序并运行）
 */
export type PcAppId =
  | 'explorer' | 'browser' | 'editor' | 'terminal' | 'cocos' | 'trae'
  | 'codex' | 'robot' | 'mines' | 'music' | 'web';

export type PcCommand =
  /** 开机：屏幕亮起来，但不把桌面糊到用户脸上 */
  | { type: 'pc.power_on' }
  | { type: 'pc.open'; app: PcAppId }
  | { type: 'pc.close'; app: PcAppId }
  | { type: 'pc.music'; action: 'play' | 'pause' | 'toggle' | 'next' | 'prev' | 'select'; track?: number }
  /** 音量 0~100，和播放器面板上的滑块是同一个值 */
  | { type: 'pc.volume'; level: number }
  /** 关掉整台电脑：屏幕熄掉、退回房间，不是关某个窗口 */
  | { type: 'pc.shutdown' }
  /** 在电脑的终端里跑一条命令，和用户手敲等价 */
  | { type: 'pc.terminal'; command: string }
  /** 在电脑的浏览器里打开工具站里的某个工具 */
  | { type: 'pc.openTool'; tool: string }
  /** 写一个源码文件：能跑的当场跑，跑不了的保存好等用户自己处理 */
  | { type: 'pc.write'; file: string; code: string; run?: boolean }
  /** 在桌面右下角弹一句提示 */
  | { type: 'pc.note'; text: string };

export type RoomCommand =
  | { type: 'robot.say'; text: string }
  | { type: 'robot.turn'; degrees: number }
  | { type: 'robot.wave' }
  /** 跳一段：groove 摇摆 / bob 蹲起 / spin 转圈 / shimmy 抖 / bow 鞠躬 / nod 点头 */
  | { type: 'robot.dance'; pattern: string; seconds?: number }
  /** 换面罩上的表情：neutral / happy / sad / angry / surprise / sleepy / love / dizzy / wink */
  | { type: 'robot.face'; face: string; hold?: number }
  | { type: 'robot.setCore'; color: string }
  | { type: 'robot.reset' }
  | { type: 'room.light'; level: number }
  | { type: 'room.flicker' }
  /** P-9 生成的场景补丁：在当前布局上直接应用，可在改造面板撤销 */
  | { type: 'room.code'; code: string; note?: string }
  | { type: 'breaker.pulse' }
  | PcCommand;

export function sendRoomCommand(command: RoomCommand): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('room:command', { detail: command }));
}

export function isPcCommand(command: RoomCommand): command is PcCommand {
  return typeof command?.type === 'string' && command.type.startsWith('pc.');
}
