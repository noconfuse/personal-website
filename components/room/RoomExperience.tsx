'use client';

/**
 * 3088，一间封闭幽暗的屋子。
 * 相机固定在屋里，只能环顾；点物件看它的内容。首页即房间。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import * as THREE from 'three';
import type { Locale } from '@/config/site';
import { ROOM_COPY, type HotspotId } from './copy';
import { buildRoomCanvases } from './textures';
import { buildRoom, CAMERA_POS, isDancePattern, isFaceKind, type RoomScene } from './build';
import { createAudioEngine, type AudioEngine, type RadioStation } from './audio';
import { speakText, stopSpeech } from '@/lib/client-tts';
import type { RoomCommand, PcCommand } from '@/lib/room-bus';
import { isPcCommand } from '@/lib/room-bus';
import { clearPcQueue, emitPcCommand } from './pc-bus';
import { CLUE_BY_HOTSPOT } from '@/lib/story-clues';
import { parseArticle } from './article';
import ArticleBlocks from './ArticleBlocks';
import RoomDesktop from './RoomDesktop';
import BoxContents, { Seeds, Water } from './BoxContents';
import { disposeMusic, getMusicState, loadTracks, next as nextMusic, pause as pauseMusic, play as playMusic, prev as prevMusic, setMusicSink, setVolume as setMusicVolume, useMusicPlaying, useMusicTitle } from './music-player';
import { attachListener, bindMusicSource, disposeSpatialAudio, resumeAudio, setAudioMuted } from './spatial-audio';
import { canReachComputer, initPcLink } from './pc-link';
import { drainComputer, initComputerPower, trickleComputer, useComputerPower } from './computer-power';
import {
  POWER_CRITICAL,
  POWER_LOW,
  canOperateRobot,
  consumePower,
  canUseComputer,
  followChargesLeft,
  MAX_FOLLOW_CHARGES,
  initRoomState,
  markDiscovered,
  maxLightLevel,
  plantStage,
  recordRoomEvent,
  recordWork,
  setLightLevel,
  setRobotOnline,
  setWorldState,
  syncRoomDay,
  tickPowerUsage,
  useRoomState,
  getRoomState,
} from './room-state';
import { getRoomDate } from './room-date';
import { chargeByFollowing } from '@/lib/room-signal';
import { roomBeaconLink, syncRoomBeacon } from '@/lib/room-beacon';
import { runSceneCode } from './scene-runtime';
import { getActiveLayout, getLayoutState, saveLayoutVersion, selectLayout, versionLabel, type LayoutState, type LayoutVersion } from './room-layout';
import type { SceneRunResult } from './scene-descriptors';

/** 电脑里能翻的作品 */
export type RoomWork = {
  slug: string;
  title: string;
  year: string;
  description: string;
  tags: string[];
  link?: string;
  github?: string;
  /** mdx 正文，供作品详情面板展开阅读 */
  content?: string;
};

/** 铁架下压着的手稿，就是原来的杂记 */
export type RoomPost = {
  slug: string;
  title: string;
  date: string;
  description: string;
  readingTime: string;
  tags: string[];
  /** frontmatter 里的 type：只区分「手稿」和「技术笔记」两组 */
  category?: string;
  content: string;
};

export type RoomProfile = { intro: string; facts: ReadonlyArray<readonly [string, string]> };

type Phase = 'inside' | 'left';

/** 水平环顾不设上限，能连续转满 360°；俯仰留余量但不让画面翻过去 */
const PITCH_LIMIT = 0.85;
/** 拖动多少像素以内算「点击」 */
const DRAG_THRESHOLD = 9;
/** 桌下铁皮箱的四位密码：陪护机铭牌上的出厂编号后四位 */
const BOX_CODE = '0417';
/** 墙上纸片点开只放大实物，不再套说明卡片 */
const PAPER_IDS: HotspotId[] = ['notice', 'poster', 'calendar', 'farm'];

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export default function RoomExperience({
  locale,
  works,
  posts,
  profile,
  brand,
  email,
}: {
  locale: Locale;
  works: RoomWork[];
  posts: RoomPost[];
  profile: RoomProfile;
  brand: string;
  email: string;
}) {
  const [mounted, setMounted] = useState(false);
  const [phase, setPhase] = useState<Phase>('inside');
  const [hover, setHover] = useState<HotspotId | null>(null);
  const [open, setOpen] = useState<HotspotId | null>(null);
  const [dragging, setDragging] = useState(false);
  const [muted, setMuted] = useState(false);
  const [found, setFound] = useState<HotspotId[]>([]);
  const [code, setCode] = useState('');
  const [boxUnlocked, setBoxUnlocked] = useState(false);
  const [boxError, setBoxError] = useState(false);
  const [boxShake, setBoxShake] = useState(false);
  /** 箱子打开后铺在屏幕上的东西 */
  const [boxLoot, setBoxLoot] = useState(false);
  const [postIndex, setPostIndex] = useState<number | null>(null);
  /** 陪护机主动搭话：不用点它，也会隔一会儿说一句 */
  const [robotLine, setRobotLine] = useState<string | null>(null);
  /** 陪护机开关：默认关，不主动说话也不发声 */
  const [robotOn, setRobotOn] = useState(false);
  const [askRobotOn, setAskRobotOn] = useState(false);
  /** 坐标刚复制完的那一下：只在按钮自己身上回执，不再多弹一行字 */
  const [beaconCopied, setBeaconCopied] = useState(false);
  /** P-9 改完屋子后的一句回执 */
  const [sceneNotice, setSceneNotice] = useState<string | null>(null);
  const [sceneHistoryOpen, setSceneHistoryOpen] = useState(false);
  const [layoutState, setLayoutState] = useState<LayoutState>(() => ({ version: 1, activeId: null, versions: [] }));
  /** 墙上纸片的实物贴图，点开直接看原件 */
  const [paperImages, setPaperImages] = useState<Record<string, string>>({});
  const robotLineTimer = useRef<number | null>(null);
  const robotOnRef = useRef(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const roomRef = useRef<RoomScene | null>(null);
  const audioRef = useRef<AudioEngine | null>(null);
  const hoverRef = useRef<HotspotId | null>(null);
  /** 断电前顶灯是几档：来电了要按这个恢复 */
  const litLevelRef = useRef(0);
  const wasBlackoutRef = useRef(false);
  const openRef = useRef<HotspotId | null>(null);
  /** 桌上那台电脑开着还是关了：关窗口不等于关机 */
  const computerOnRef = useRef(true);
  const phaseRef = useRef<Phase>('inside');
  const pointerRef = useRef(new THREE.Vector2(0, 0));
  const dragRef = useRef({ active: false, moved: 0, x: 0, y: 0 });
  const viewRef = useRef({ yaw: 0, pitch: -0.04, targetYaw: 0, targetPitch: -0.04 });
  const pickRef = useRef<(() => HotspotId | null) | null>(null);
  const controlRef = useRef<RoomScene['control'] | null>(null);
  // 收音机频段：每次进屋从 87.3 开始，不做持久化——它是随时能拧的东西
  const [radioStation, setRadioStation] = useState<RadioStation>(0);
  // 旋钮的累计角度，每换一台拧一格，让旋转有连续方向感
  const [radioDial, setRadioDial] = useState(0);
  // 收音机自己的开关：它自己会走过去关掉，那个声音却不归它管
  const [radioPowered, setRadioPowered] = useState(true);
  const [radioReturn, setRadioReturn] = useState(false);
  // 是它自己关的，还是你伸手关的——面板上那句提示不一样
  const [radioAutoOff, setRadioAutoOff] = useState(false);
  const radioAutoOffRef = useRef(false);
  /** 在这台上通过电就算接上了：之后关掉喇叭也断不掉，闸照样要跳 */
  const recursionArmedRef = useRef(false);
  const radioReturnRef = useRef(0);
  // 打开面板的那一刻要读最新值，但不该因为跳闸而重跑这个 effect
  const breakerOffRef = useRef(false);

  const roomState = useRoomState();
  // 总闸跳了：电还在账上，只是过不来。灯、电脑、P-9 一起停
  const breakerOff = roomState.world.breaker === 'off';
  useEffect(() => {
    breakerOffRef.current = breakerOff;
  }, [breakerOff]);
  const chargesLeft = followChargesLeft(roomState);
  const chargesUsed = MAX_FOLLOW_CHARGES - chargesLeft;
  const musicPlaying = useMusicPlaying();
  const musicTitle = useMusicTitle();
  const copy = ROOM_COPY[locale];
  const panels = copy.panels;
  const inside = phase === 'inside';
  const visible = phase !== 'left';
  const total = Object.keys(copy.labels).length;
  // 在身上、还没用掉的东西：都摆在顶部，省得玩家忘了自己拿着什么
  const carried = [
    roomState.world.key === 'held' ? { id: 'key', label: copy.hud.items.key, use: copy.hud.uses.key } : null,
    roomState.world.fuse === 'held' ? { id: 'fuse', label: copy.hud.items.fuse, use: copy.hud.uses.fuse } : null,
    roomState.world.seed === 'packet' ? { id: 'seed', label: copy.hud.items.seed, use: copy.hud.uses.seed } : null,
  ].filter((item): item is { id: string; label: string; use: string } => item !== null);

  const otherHref = locale === 'en' ? '/' : '/en';

  useEffect(() => setMounted(true), []);

  // 屋内账本：进入房间就按屋内日期结算一次，之后每分钟检查是否翻日
  useEffect(() => {
    initRoomState();
    // 坐标链接：访客上报一次，房主读回累计信号
    void syncRoomBeacon();
    // 电脑有自己的电芯，和 P-9 之间还隔着一条蓝牙
    initComputerPower();
    initPcLink();
    const dayTimer = window.setInterval(() => syncRoomDay(), 60_000);
    const powerTimer = window.setInterval(() => tickPowerUsage(), 30_000);
    return () => {
      window.clearInterval(dayTimer);
      window.clearInterval(powerTimer);
    };
  }, []);

  // 保险箱是一次性解锁：账本里记着 open，下次进屋箱子就该已经开着
  useEffect(() => {
    setBoxUnlocked(roomState.world.safe === 'open');
  }, [roomState.world.safe]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    robotOnRef.current = robotOn;
  }, [robotOn]);

  /** 只出字幕、不出声：用于电力不足这类机器做不到的提示 */
  const showRobotNotice = useCallback((text: string) => {
    if (robotLineTimer.current !== null) window.clearTimeout(robotLineTimer.current);
    setRobotLine(text);
    robotLineTimer.current = window.setTimeout(() => setRobotLine(null), 4200);
  }, []);

  /**
   * 让陪护机开口说话：一律走云端 TTS，不再有本地/系统嗓音兜底。
   * 什么时候说由交互决定；每次发声都要从屋里的电池里扣一点电。
   */
  const speak = useCallback((text: string) => {
    const value = String(text ?? '').trim();
    if (!value || typeof window === 'undefined') return;
    // 关机状态不发声；唤醒确认里会先把 robotOnRef 置上，再让 P-9 报第一句
    if (!robotOnRef.current) return;
    if (!canOperateRobot()) {
      showRobotNotice(panels.robot.noPower);
      return;
    }
    consumePower(0.18 + Math.min(value.length, 160) * 0.002);
    audioRef.current?.hover();
    speakText(value, locale);
  }, [locale, panels.robot.noPower, showRobotNotice]);

  /** 说一句并配上字幕，几秒后自动收掉 */
  const sayRobotLine = useCallback((text: string) => {
    if (robotLineTimer.current !== null) window.clearTimeout(robotLineTimer.current);
    setRobotLine(text);
    speak(text);
    robotLineTimer.current = window.setTimeout(() => setRobotLine(null), 5200);
  }, [speak]);

  /** 电脑开机 / 关机：屏幕、上下文、账本三处一起改，不能只关窗口 */
  const applyComputerPower = useCallback((on: boolean) => {
    computerOnRef.current = on;
    roomRef.current?.setComputerOn(on);
    setWorldState({ computerOn: on });
  }, []);

  /**
   * P-9 的音乐指令：直接驱动房间级播放器，不用把电脑桌面拉起来。
   * 说「关掉音乐」就只是关掉音乐，屏幕不该跳出来。
   */
  const applyMusicCommand = useCallback((command: Extract<PcCommand, { type: 'pc.music' }>) => {
    const music = getMusicState();
    // 音乐是那台电脑上的软件：机器关着就先开机，别让它凭空出声
    if (!computerOnRef.current) applyComputerPower(true);
    if (command.action === 'pause') {
      pauseMusic();
      return;
    }
    if (command.action === 'next') {
      nextMusic();
      // 换歌是「放下一首」，不是「只挪一下进度」：本来没在放就接着放
      if (!getMusicState().playing) playMusic();
      return;
    }
    if (command.action === 'prev') {
      prevMusic();
      if (!getMusicState().playing) playMusic();
      return;
    }
    if (!music.tracks.length) {
      showRobotNotice(copy.labels.musicEmpty);
      return;
    }
    if (command.action === 'select') {
      const index = Math.max(0, Math.floor(Number(command.track ?? 1) - 1));
      if (index >= music.tracks.length) {
        showRobotNotice(copy.labels.musicEmpty);
        return;
      }
      drainComputer(0.2);
      playMusic(index);
      return;
    }
    if (music.playing) {
      // toggle 才是「再按一次就停」，play 只负责开始
      if (command.action === 'toggle') pauseMusic();
      return;
    }
    drainComputer(0.3);
    playMusic();
  }, [showRobotNotice, copy.labels.musicEmpty, applyComputerPower]);

  const applySceneResult = useCallback((result: SceneRunResult) => {
    roomRef.current?.custom.apply(result);
    saveLayoutVersion(result);
    recordWork('scene', {
      zh: result.note || '给屋子加了一样东西。',
      en: result.note || 'Added something to the room.',
    });
    setLayoutState(getLayoutState());
    setSceneNotice(panels.scene.applied);
    showRobotNotice(panels.scene.applied);
  }, [panels.scene.applied, showRobotNotice]);

  const handleSceneCode = useCallback(async (command: Extract<RoomCommand, { type: 'room.code' }>) => {
    try {
      // 在当前布局上打补丁：旧物件自动保留，只有 remove / 同 id 覆盖才会变
      const result = await runSceneCode(command.code, command.note ?? '', getActiveLayout());
      applySceneResult(result);
      setOpen(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setSceneNotice(`${panels.scene.error}${message}`);
      showRobotNotice(panels.scene.error);
    }
  }, [applySceneResult, panels.scene.error, showRobotNotice]);

  /** 直接切到任一版本；id=null 回到原始版。切换后关掉面板，让用户立刻看到屋子。 */
  const selectScene = useCallback((id: string | null) => {
    const active = selectLayout(id);
    if (active) roomRef.current?.custom.apply(active);
    else roomRef.current?.custom.clear();
    setLayoutState(getLayoutState());
    setSceneNotice(null);
    setSceneHistoryOpen(false);
  }, []);

  /** 中控指令统一入口：终端、AI 对话、未来自动化都从这里耗电并受限 */
  const applyRoomCommand = useCallback((command: RoomCommand) => {
    if (!command) return;

    // 场景改造不碰电脑和机器人开关：直接落到场景里，可用「改造」面板撤销
    if (command.type === 'room.code') {
      void handleSceneCode(command);
      return;
    }

    // 电脑指令：P-9 也能操作桌上那台机器，走同一条总线
    if (isPcCommand(command)) {
      if (!canUseComputer()) {
        showRobotNotice(copy.labels.computerDead);
        return;
      }
      // 它俩是蓝牙连的，链路断了 P-9 够不到那台机器
      if (!canReachComputer()) {
        showRobotNotice(copy.labels.noBluetooth);
        return;
      }

      // 音乐是房间级播放器，不用把电脑打开：P-9 说「关掉音乐」就只是关掉音乐
      if (command.type === 'pc.music') {
        applyMusicCommand(command);
        return;
      }
      // 音量同理：动的是播放器，不是屏幕
      if (command.type === 'pc.volume') {
        const level = Math.max(0, Math.min(100, Math.round(Number(command.level) || 0)));
        setMusicVolume(level / 100);
        showRobotNotice(`${copy.labels.volume} ${level}%`);
        recordRoomEvent('control', 'pc.volume', {
          zh: `音量调到 ${level}%。`,
          en: `Volume set to ${level}%.`,
        });
        return;
      }
      // 关电脑是关整台机器，不是关某个窗口
      if (command.type === 'pc.shutdown') {
        // 桌面没打开过也得能关机：屏幕本来就亮着，那台机器就是开着的
        if (!computerOnRef.current) {
          showRobotNotice(copy.labels.computerAlreadyOff);
          return;
        }
        openRef.current = null;
        setOpen(null);
        audioRef.current?.close();
        clearPcQueue();
        // 音乐是跑在那台机器上的软件：机器关了，歌必须停
        pauseMusic();
        // 屏幕要真的黑下去，否则机器人说关了、场景里还亮着
        applyComputerPower(false);
        recordRoomEvent('control', 'pc.shutdown', { zh: '电脑关机了。', en: 'The computer was shut down.' });
        return;
      }
      if (command.type === 'pc.note') {
        showRobotNotice(command.text);
        return;
      }
      // 开机就是开机：屏幕亮起来，不打开桌面，也不打断用户在看的东西
      if (command.type === 'pc.power_on') {
        if (computerOnRef.current) {
          showRobotNotice(copy.labels.computerAlreadyOn);
          return;
        }
        applyComputerPower(true);
        recordRoomEvent('control', 'pc.power', { zh: '电脑开机了。', en: 'The computer was switched on.' });
        return;
      }
      // 关掉播放器就是「别放了」：不管桌面开没开，歌都先停掉
      if (command.type === 'pc.close' && command.app === 'music') {
        pauseMusic();
        if (openRef.current) emitPcCommand(command);
        recordRoomEvent('control', 'pc.music', { zh: '音乐停了。', en: 'The music stopped.' });
        return;
      }

      // 机器人操作电脑立刻生效，但不抢画面：桌面一直挂着，只是平时把画面藏起来，
      // 所以开应用、跑终端、写程序当场就执行，用户点开电脑时直接看到结果。
      if (command.type === 'pc.open' || command.type === 'pc.write' || command.type === 'pc.terminal' || command.type === 'pc.openTool') {
        if (!computerOnRef.current) applyComputerPower(true);
        emitPcCommand(command);
        if (command.type === 'pc.write') {
          recordRoomEvent('control', 'pc.write', { zh: '电脑上写了一段程序。', en: 'A program was written on the computer.' });
        } else if (command.type === 'pc.terminal') {
          recordRoomEvent('control', 'pc.terminal', { zh: '终端里记下了一条命令。', en: 'A command was entered in the terminal.' });
        }
        return;
      }

      emitPcCommand(command);
      return;
    }

    const control = controlRef.current;
    if (!control) return;
    const needsRobot = command.type.startsWith('robot.') || command.type === 'room.flicker';
    if (needsRobot && !robotOnRef.current) {
      showRobotNotice(panels.robot.offline);
      return;
    }
    if (needsRobot && !canOperateRobot()) {
      showRobotNotice(panels.robot.noPower);
      return;
    }
    switch (command.type) {
      case 'robot.say':
        speak(command.text);
        break;
      case 'robot.turn':
        consumePower(0.08);
        control.robot.turn(command.degrees);
        recordRoomEvent('control', 'robot.turn', { zh: '陪护机转了个方向。', en: 'P-9 turned.' });
        break;
      case 'robot.wave':
        consumePower(0.08);
        control.robot.wave();
        recordRoomEvent('control', 'robot.wave', { zh: '陪护机挥了挥手。', en: 'P-9 waved.' });
        break;
      case 'robot.dance': {
        const seconds = Number(command.seconds) || 4;
        consumePower(0.2 + seconds * 0.12);
        control.robot.dance(isDancePattern(command.pattern) ? command.pattern : 'groove', seconds);
        recordRoomEvent('control', 'robot.dance', { zh: '陪护机动了起来。', en: 'P-9 started moving.' });
        break;
      }
      case 'robot.face': {
        consumePower(0.05);
        control.robot.setFace(isFaceKind(command.face) ? command.face : 'neutral', command.hold);
        recordRoomEvent('control', 'robot.face', { zh: '陪护机的表情变了。', en: 'P-9’s face changed.' });
        break;
      }
      case 'robot.setCore':
        consumePower(0.06);
        control.robot.setCore(command.color);
        recordRoomEvent('control', 'robot.core', { zh: '陪护机的胸腔灯变了颜色。', en: 'P-9’s chest light changed colour.' });
        break;
      case 'robot.reset': {
        consumePower(0.12);
        control.robot.reset();
        const resetLevel = clamp(1, 0, maxLightLevel());
        setLightLevel(resetLevel);
        control.room.light(resetLevel);
        recordRoomEvent('control', 'robot.reset', { zh: '陪护机复位了。', en: 'P-9 reset.' });
        break;
      }
      case 'room.light': {
        const wanted = Number(command.level) || 0;
        const level = clamp(wanted, 0, maxLightLevel());
        setLightLevel(level);
        control.room.light(level);
        recordRoomEvent('control', 'room.light', {
          zh: level === 0 ? '灯关了。' : wanted > level ? '灯只能亮到这一点。' : '灯亮了。',
          en: level === 0 ? 'The light went off.' : wanted > level ? 'The light could only rise this far.' : 'The light came on.',
        });
        if (level < wanted - 0.01) showRobotNotice(copy.hud.lowPower);
        break;
      }
      case 'room.flicker':
        consumePower(0.3);
        control.room.flicker();
        recordRoomEvent('control', 'room.flicker', { zh: '灯闪了一下。', en: 'The light flickered.' });
        break;
      case 'breaker.pulse':
        control.breaker.pulse();
        recordRoomEvent('control', 'breaker.signal', { zh: '配电箱的小灯亮了一下。', en: 'The breaker lamp flickered.' });
        break;
    }
  }, [speak, showRobotNotice, applyMusicCommand, applyComputerPower, panels.robot.noPower, panels.robot.offline, copy.hud.lowPower, copy.labels.computerDead, copy.labels.noBluetooth, copy.labels.volume, copy.labels.computerAlreadyOff]);

  // 音效引擎：只在浏览器里造，卸载时收干净
  useEffect(() => {
    if (!mounted) return;
    const engine = createAudioEngine();
    audioRef.current = engine;
    return () => {
      audioRef.current = null;
      engine.dispose();
    };
  }, [mounted]);

  // 占据首页：给 html 打标记，把普通版页面藏起来
  useEffect(() => {
    if (!mounted || !visible) return;
    const root = document.documentElement;
    root.setAttribute('data-room', 'on');
    return () => {
      root.removeAttribute('data-room');
    };
  }, [mounted, visible]);

  const closePanel = useCallback(() => {
    if (openRef.current) audioRef.current?.close();
    audioRef.current?.radioOff();
    openRef.current = null;
    setOpen(null);
    // 电脑关了，还没领走的指令就别留着，免得下次开电脑时突然自己动起来
    clearPcQueue();
  }, []);

  /** 和陪护机说话：唤起 AI 聊天悬浮窗；断电或关机时不给入口 */
  const talkToRobot = useCallback(() => {
    if (!canOperateRobot()) {
      showRobotNotice(panels.robot.noPower);
      return;
    }
    if (!getRoomState().robotOn) {
      showRobotNotice(panels.robot.offline);
      return;
    }
    closePanel();
    recordRoomEvent('interact', 'robot.chat', { zh: '玩家来找 P-9 说话。', en: 'The player came to talk to P-9.' });

    // 聊天框固定在右下角：机器人旁边太挡视线，用户反馈还是右下角顺手
    window.dispatchEvent(new CustomEvent('luma:chat-open', { detail: { persona: 'robot' } }));
  }, [closePanel, showRobotNotice, panels.robot.noPower, panels.robot.offline]);

  /** 桌面编辑器调用：只把受控的 robot / room / log 交给用户代码，并把输出回给编辑器 */
  const runRobotScript = useCallback((source: string): string[] => {
    const lines: string[] = [];
    const print = (...args: unknown[]) => {
      lines.push(args.map((arg) => (typeof arg === 'object' ? JSON.stringify(arg) : String(arg))).join(' '));
    };
    const control = controlRef.current;
    if (!control) return ['ERROR: 场景还没准备好'];
    const robot = {
      turn: (degrees: unknown) => applyRoomCommand({ type: 'robot.turn', degrees: Number(degrees) || 0 }),
      wave: () => applyRoomCommand({ type: 'robot.wave' }),
      dance: (pattern: unknown, seconds: unknown) => {
        const name = String(pattern ?? 'groove');
        applyRoomCommand({ type: 'robot.dance', pattern: name, seconds: Number(seconds) || 4 });
        print('DANCE:', name, `${Number(seconds) || 4}s`);
      },
      stopDance: () => control.robot.stopDance(),
      face: (kind: unknown, hold: unknown) => {
        const name = String(kind ?? 'neutral');
        applyRoomCommand({ type: 'robot.face', face: name, hold: Number(hold) || undefined });
        print('FACE:', name);
      },
      setCore: (color: unknown) => applyRoomCommand({ type: 'robot.setCore', color: String(color ?? '') }),
      reset: () => applyRoomCommand({ type: 'robot.reset' }),
      say: (text: unknown) => {
        const value = String(text ?? '');
        applyRoomCommand({ type: 'robot.say', text: value });
        print('SAY:', value);
      },
    };
    const room = {
      light: (level: unknown) => applyRoomCommand({ type: 'room.light', level: Number(level) || 0 }),
      flicker: () => applyRoomCommand({ type: 'room.flicker' }),
    };
    try {
      const run = new Function('robot', 'room', 'log', `"use strict";\n${source}`) as (
        robotApi: typeof robot,
        roomApi: typeof room,
        log: (...args: unknown[]) => void,
      ) => void;
      run(robot, room, print);
      if (lines.length === 0) lines.push('OK');
    } catch (error) {
      lines.push(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
    }
    return lines;
  }, [applyRoomCommand]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    setMuted(next);
    audioRef.current?.setMuted(next);
    // 喇叭按钮关掉的是整个房间的声音，包括电脑放的歌
    setAudioMuted(next);
  }, [muted]);

  /** 点机器人胸口那个核心：开要确认，关直接关 */
  const toggleRobot = useCallback(() => {
    if (!robotOn) {
      if (!canOperateRobot()) {
        showRobotNotice(panels.robot.noPower);
        return;
      }
      setAskRobotOn(true);
      return;
    }
    robotOnRef.current = false;
    setRobotOn(false);
    setAskRobotOn(false);
    setRobotLine(null);
    recordRoomEvent('control', 'robot.power', { zh: 'P-9 关机了。', en: 'P-9 was switched off.' });
    stopSpeech();
  }, [robotOn, showRobotNotice, panels.robot.noPower]);

  // 悬停到物件上：一点极轻的反馈音
  useEffect(() => {
    if (hover) audioRef.current?.hover();
  }, [hover]);

  // 打开面板：按物件的不同发出不同的声音；顺便记下「已查看」
  useEffect(() => {
    if (!open) return;
    audioRef.current?.open();
    if (open === 'radio') {
      // 每次打开都是刚把它拧开的样子：开关回位，残留声清掉。
      // 但总闸跳着的时候它根本没电，别替玩家把它拧开
      const powered = !breakerOffRef.current;
      setRadioPowered(powered);
      setRadioReturn(false);
      setRadioAutoOff(false);
      // 重新拧开就是新的一次：上一回的跳闸不该把这一回也堵住
      radioAutoOffRef.current = false;
      recursionArmedRef.current = false;
      if (radioReturnRef.current) { window.clearTimeout(radioReturnRef.current); radioReturnRef.current = 0; }
      if (powered) audioRef.current?.radio(radioStation, locale);
    }
    if (open === 'tv') audioRef.current?.tv();
    setFound((prev) => (prev.indexOf(open) >= 0 ? prev : prev.concat(open)));
    setBoxError(false);
    setCode('');
    markDiscovered(open, {
      zh: `第一次查看了${open}。`,
      en: `Looked at ${open} for the first time.`,
    });
    const clue = CLUE_BY_HOTSPOT[open];
    if (clue) markDiscovered(clue);
    recordRoomEvent('inspect', open, {
      zh: `查看了${open}。`,
      en: `Looked at ${open}.`,
    });
  }, [open]);

  // 104.7：那个东西在抽电。灯闪两下，总闸自己顶下来——不是你关的，是保护跳了
  useEffect(() => {
    if (open !== 'radio' || radioStation !== 1) {
      recursionArmedRef.current = false;
      return;
    }
    if (breakerOff) return;
    // 只要在这台上通过电，它就已经接上了。你伸手关掉的只是喇叭
    if (radioPowered) recursionArmedRef.current = true;
    if (!recursionArmedRef.current || radioAutoOffRef.current) return;

    // 还开着：听几秒，先让顶灯抖，再让闸顶下来
    // 已经关了：不等了——线还连着，撑不了多久。灯不用再抖，断电那下自己会闪
    const stillOn = radioPowered;
    const surge = stillOn ? window.setTimeout(() => roomRef.current?.control.room.flicker(), 6800) : 0;
    const trip = window.setTimeout(() => {
      radioAutoOffRef.current = true;
      recursionArmedRef.current = false;
      audioRef.current?.breaker();
      // 机器已经关掉的就别再关一次：只剩闸自己落下的声音
      if (stillOn) {
        audioRef.current?.powerOff();
        setRadioPowered(false);
      }
      setRadioAutoOff(true);
      setRadioReturn(false);
      if (radioReturnRef.current) window.clearTimeout(radioReturnRef.current);
      radioReturnRef.current = window.setTimeout(() => setRadioReturn(true), 1500);
      // 只掉一点：跳闸不是把屋子耗干，是过流保护
      consumePower(1);
      setWorldState({ breaker: 'off' });
      recordRoomEvent('system', 'breaker', {
        zh: stillOn ? '灯闪了两下，总闸自己跳了。' : '收音机已经关了，灯还是闪了两下——总闸照样跳了。',
        en: stillOn
          ? 'The lights blinked twice and the main breaker tripped on its own.'
          : 'The radio was already off. The lights blinked twice anyway — the main still tripped.',
      });
      roomRef.current?.control.breaker.pulse();
    }, stillOn ? 8800 : 2800);
    return () => { window.clearTimeout(surge); window.clearTimeout(trip); };
  }, [open, radioPowered, radioStation, breakerOff]);

  // 箱盖开合要跟着解锁状态走，场景重建后也要补上
  useEffect(() => {
    roomRef.current?.setBoxOpen(boxUnlocked);
  }, [boxUnlocked, phase]);

  // 暗格盖板、窗台那株：都按存档补回原样，别让它们随刷新回到最初
  useEffect(() => {
    roomRef.current?.setCacheOpen(roomState.world.cache === 'open');
    roomRef.current?.setPlantStage(plantStage(roomState));
  }, [roomState.world.cache, roomState.world.seed, roomState.world.plantedDay, roomState.lastDay, phase]);

  // 机器人身上的胸口核心就是开关指示灯
  useEffect(() => {
    roomRef.current?.setRobotPowered(robotOn);
  }, [robotOn, phase]);

  // 开机本身也要耗电，状态跟着开关走
  useEffect(() => {
    setRobotOnline(robotOn);
  }, [robotOn]);

  // 断电：电量见底，或者总闸跳了。顶灯灭、机器人停机、电脑退出桌面；
  // 环境光（窗缝的海光）留着，看得见屋子，也看得见配电箱在哪
  useEffect(() => {
    const blackout = roomState.power <= POWER_CRITICAL || breakerOff;
    const wasBlackout = wasBlackoutRef.current;
    wasBlackoutRef.current = blackout;

    // 断电时账本里那一档会被压到 0，来电后要按原样恢复，否则屋里永远是黑的
    if (blackout) {
      if (roomState.lightLevel > 0) litLevelRef.current = roomState.lightLevel;
    } else if (wasBlackout && roomState.lightLevel === 0 && litLevelRef.current > 0) {
      // 来电：灯档位下一轮会跟着状态回来，这里先把黑屏标记清掉，别让环境光一直压着
      setLightLevel(litLevelRef.current);
    }
    if (roomState.lightLevel > 0) litLevelRef.current = roomState.lightLevel;

    const level = blackout ? 0 : Math.min(roomState.lightLevel, maxLightLevel());
    roomRef.current?.control.room.light(level);
    roomRef.current?.setBlackout(blackout);
    if (!blackout) return;
    if (robotOn) {
      robotOnRef.current = false;
      setRobotOn(false);
      setRobotLine(null);
      stopSpeech();
    }
    if (openRef.current === 'computer') closePanel();
  }, [roomState.power, roomState.lightLevel, robotOn, closePanel, breakerOff]);

  // 放歌掉的是电脑自己的电芯，不是屋里的电
  useEffect(() => {
    if (!musicPlaying) return;
    const timer = window.setInterval(() => drainComputer(0.05), 4000);
    return () => window.clearInterval(timer);
  }, [musicPlaying]);

  // 屋里还有电时，电脑插在墙上慢慢回一点；屋里断电（没电或总闸跳了）就靠它自己那块电芯
  useEffect(() => {
    if (roomState.power <= POWER_CRITICAL || breakerOff) return;
    const timer = window.setInterval(() => trickleComputer(1), 60000);
    return () => window.clearInterval(timer);
  }, [roomState.power, breakerOff]);

  // 断电就唱不动了：声音停下，但曲目还留在那儿，等来电
  useEffect(() => {
    if (musicPlaying && (roomState.power <= POWER_CRITICAL || breakerOff)) pauseMusic();
  }, [roomState.power, musicPlaying, breakerOff]);

  // 离开房间：音频图和播放器一起收掉
  useEffect(() => () => {
    disposeMusic();
    disposeSpatialAudio();
  }, []);

  // 开关关掉或离开房间：字幕和声音都立刻收掉
  useEffect(() => {
    if (robotOn && inside) return;
    setRobotLine(null);
    if (robotLineTimer.current !== null) window.clearTimeout(robotLineTimer.current);
    stopSpeech();
  }, [robotOn, inside]);

  // 曲库在房间层就要备好：P-9 说「放首歌」时不能等电脑桌面先被打开过
  useEffect(() => { void loadTracks(); }, []);

  // 房间中控总线：终端、AI 对话、未来的自动化统一从这里驱动场景
  useEffect(() => {
    const onCommand = (event: Event) => {
      applyRoomCommand((event as CustomEvent<RoomCommand>).detail);
    };
    window.addEventListener('room:command', onCommand);
    return () => window.removeEventListener('room:command', onCommand);
  }, [applyRoomCommand]);

  // 卸载时把字幕定时器收干净
  useEffect(() => () => {
    if (robotLineTimer.current !== null) window.clearTimeout(robotLineTimer.current);
    stopSpeech();
  }, []);

  // 它开口的时候，胸腔核心也跟着加速
  useEffect(() => {
    roomRef.current?.setRobotActive(!!robotLine);
  }, [robotLine, phase]);

  /* ---- 铁皮箱密码锁 ---- */
  const pressDigit = useCallback((digit: string) => {
    setBoxError(false);
    setCode((prev) => (prev.length >= 4 ? prev : prev + digit));
  }, []);

  const submitCode = useCallback(() => {
    if (code === BOX_CODE) {
      setCode('');
      setBoxError(false);
      setBoxUnlocked(true);
      // 箱子里那串钥匙从这一刻就在手上；已经用来开过暗格的就别再标回 held
      setWorldState({ safe: 'open', key: roomState.world.key === 'used' ? 'used' : 'held' });
      markDiscovered('safe.open', { zh: '保险箱打开了。', en: 'The safe is open.' });
      markDiscovered('clue:identity');
      markDiscovered('clue:ration');
      recordRoomEvent('interact', 'safe', { zh: '保险箱密码对了。', en: 'The safe code worked.' });
      // 锁扣、铰链、盖子落定：先响，再让盖子转上来
      audioRef.current?.boxOpen();
      window.setTimeout(() => {
        closePanel();
        setBoxLoot(true);
      }, 720);
    } else {
      setCode('');
      setBoxError(true);
      setBoxShake(true);
      recordRoomEvent('attempt', 'safe', { zh: '保险箱密码不对。', en: 'The safe code was wrong.' });
      audioRef.current?.error();
      window.setTimeout(() => setBoxShake(false), 460);
    }
  }, [code, closePanel, roomState.world.key]);

  /** 门后暗格：钥匙在手上才撬得开 */
  const openCache = useCallback(() => {
    if (roomState.world.cache === 'open') return;
    if (roomState.world.safe !== 'open' || roomState.world.key !== 'held') return;
    // 家底到手：种子进外套口袋，水留在缝里
    setWorldState({ cache: 'open', key: 'used', seed: 'packet' });
    roomRef.current?.setCacheOpen(true);
    audioRef.current?.boxOpen();
    markDiscovered('cache.open', { zh: '门后的暗格撬开了。', en: 'The hidden compartment is open.' });
    recordRoomEvent('interact', 'cache', {
      zh: '用钥匙撬开了门后的暗格。',
      en: 'Pried open the compartment behind the door with the key.',
    });
  }, [roomState.world.cache, roomState.world.safe, roomState.world.key]);

  /** 种子按进窗台的铁罐 */
  const plantSeed = useCallback(() => {
    if (roomState.world.seed !== 'packet') return;
    setWorldState({ seed: 'planted', plantedDay: getRoomDate().key });
    roomRef.current?.setPlantStage(1);
    markDiscovered('seed.planted', { zh: '把种子种进了窗台。', en: 'Pressed the seeds into the can.' });
    recordRoomEvent('interact', 'sill', {
      zh: '把种子种进了窗台的铁罐。',
      en: 'Planted the seeds in the tin can on the windowsill.',
    });
  }, [roomState.world.seed]);

  // 密码键盘也接受实体键盘输入
  useEffect(() => {
    if (open !== 'box' || boxUnlocked) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key >= '0' && event.key <= '9') {
        pressDigit(event.key);
      } else if (event.key === 'Backspace') {
        setBoxError(false);
        setCode((prev) => prev.slice(0, -1));
      } else if (event.key === 'Enter') {
        event.preventDefault();
        submitCode();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, boxUnlocked, pressDigit, submitCode]);

  /* ---- 场景与渲染循环 ---- */
  useEffect(() => {
    if (!mounted || !visible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const canvases = buildRoomCanvases({
      copy,
      projects: works,
      brand,
      email,
      maker: copy.panels.robot.maker,
    });
    // 墙上那些纸片在面板里直接展示原件，展示的就是场景里用的那张 canvas
    const jpeg = (canvas: HTMLCanvasElement) => canvas.toDataURL('image/jpeg', 0.88);
    setPaperImages({
      notice: jpeg(canvases.posterNotice),
      poster: jpeg(canvases.posterAd),
      calendar: jpeg(canvases.calendar),
      farm: jpeg(canvases.farm),
    });
    const room = buildRoom(canvases);
    roomRef.current = room;
    controlRef.current = room.control;
    // 场景刚建好时把当前电力状态补上，否则首次挂载/重建后灯和屏幕会停在「有电」的样子
    const current = getRoomState();
    const initialBlackout = current.power <= POWER_CRITICAL || current.world.breaker === 'off';
    room.control.room.light(initialBlackout ? 0 : current.lightLevel);
    room.setBlackout(initialBlackout);
    room.setComputerOn(computerOnRef.current);
    room.setRobotPowered(robotOnRef.current);
    // 保险箱开过一次就一直是开着的：不补这一下，场景重建后盖子会回到合上的样子
    room.setBoxOpen(current.world.safe === 'open');
    // 暗格和窗台那株同理
    room.setCacheOpen(current.world.cache === 'open');
    room.setPlantStage(plantStage(current));
    // 上次保存的改造在场景建好时立刻贴回去，刷新后不会丢
    const activeLayout = getActiveLayout();
    if (activeLayout) room.custom.apply(activeLayout);
    setLayoutState(getLayoutState());
    // 屏幕的亮灭是准的，账本跟着屏幕走：否则 P-9 会照着旧读数说电脑还开着
    if (current.world.computerOn !== computerOnRef.current) {
      setWorldState({ computerOn: computerOnRef.current });
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    } catch {
      room.dispose();
      setPhase('left');
      return;
    }
    const maxDpr = Math.min(window.devicePixelRatio || 1, 2);
    let dpr = maxDpr;
    renderer.setPixelRatio(dpr);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    const camera = new THREE.PerspectiveCamera(48, 1, 0.05, 40);
    camera.position.copy(CAMERA_POS);
    camera.rotation.order = 'YXZ';

    // 3D 音频：listener 挂在相机上（人头会转），声源挂在电脑那个 group 上
    attachListener(camera);
    setMusicSink({
      attach: (element) => bindMusicSource(element, room.musicAnchor),
      resume: resumeAudio,
    });

    const raycaster = new THREE.Raycaster();
    // 只有第 1 层的拾取盒会被射线命中
    raycaster.layers.set(1);
    raycaster.far = 14;
    const targets = room.hotspots.map((hotspot) => hotspot.target);
    const idByObject = new Map(room.hotspots.map((hotspot) => [hotspot.target, hotspot.id] as const));
    // 门边的细线索容易被门 / 告示的大拾取盒盖住：就近命中里优先选更小的目标
    const hitVolume = (object: THREE.Object3D): number => {
      const params = (object as THREE.Mesh).geometry && ((object as THREE.Mesh).geometry as THREE.BoxGeometry).parameters;
      return params ? params.width * params.height * params.depth : Number.POSITIVE_INFINITY;
    };

    const pick = (): HotspotId | null => {
      raycaster.setFromCamera(pointerRef.current, camera);
      const hits = raycaster.intersectObjects(targets, false);
      if (!hits.length) return null;
      const nearest = hits[0].distance;
      const close = hits.filter((hit) => hit.distance <= nearest + 0.5);
      close.sort((a, b) => hitVolume(a.object) - hitVolume(b.object) || a.distance - b.distance);
      return idByObject.get(close[0].object) ?? null;
    };
    pickRef.current = pick;

    const resize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // 竖屏水平视野太窄：放宽垂直 fov，别让顶灯糊满屏、屋里的东西缩成一小块
      camera.fov = camera.aspect < 0.85 ? 48 + (0.85 - camera.aspect) * 42 : 48;
      camera.updateProjectionMatrix();
    };
    resize();
    window.addEventListener('resize', resize);

    let raf = 0;
    let lastFrame = 0;
    let frameSum = 0;
    let frameCount = 0;
    let pickTick = 0;
    const started = performance.now();
    const loop = (now: number) => {
      const elapsed = (now - started) / 1000;
      const view = viewRef.current;
      view.yaw += (view.targetYaw - view.yaw) * 0.12;
      view.pitch += (view.targetPitch - view.pitch) * 0.12;
      // 一点点呼吸感的晃动，让画面不像静止的图
      camera.rotation.y = view.yaw + Math.sin(elapsed * 0.24) * 0.005;
      camera.rotation.x = view.pitch + Math.sin(elapsed * 0.17) * 0.0026;

      room.update(elapsed);
      renderer.render(room.scene, camera);

      // 拾取隔帧做一次就够了，肉眼分不出来
      if (phaseRef.current === 'inside' && !dragRef.current.active && !openRef.current && pickTick % 2 === 0) {
        const id = pick();
        if (id !== hoverRef.current) {
          hoverRef.current = id;
          room.setHover(id);
          setHover(id);
        }
      }
      pickTick++;

      // 自适应分辨率：持续掉帧就退一档，帧率有余量再慢慢升回去
      if (lastFrame > 0) {
        frameSum += now - lastFrame;
        frameCount++;
      }
      lastFrame = now;
      if (frameCount >= 45) {
        const avg = frameSum / frameCount;
        frameSum = 0;
        frameCount = 0;
        if (avg > 22 && dpr > 1) {
          dpr = Math.max(1, dpr - 0.25);
          renderer.setPixelRatio(dpr);
        } else if (avg < 13 && dpr < maxDpr) {
          dpr = Math.min(maxDpr, dpr + 0.25);
          renderer.setPixelRatio(dpr);
        }
      }

      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      pickRef.current = null;
      roomRef.current = null;
      controlRef.current = null;
      room.dispose();
      renderer.dispose();
    };
  }, [mounted, visible, copy, works, brand, email]);

  /* ---- 拖动环顾、点击查看、按键离开 ---- */
  useEffect(() => {
    if (!mounted || !inside) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const setPointer = (clientX: number, clientY: number) => {
      pointerRef.current.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    };

    const onDown = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      audioRef.current?.start();
      setPointer(event.clientX, event.clientY);
      dragRef.current.active = true;
      dragRef.current.moved = 0;
      dragRef.current.x = event.clientX;
      dragRef.current.y = event.clientY;
      setDragging(true);
      canvas.setPointerCapture?.(event.pointerId);
    };

    const onMove = (event: PointerEvent) => {
      setPointer(event.clientX, event.clientY);
      const drag = dragRef.current;
      if (!drag.active) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      drag.x = event.clientX;
      drag.y = event.clientY;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      const view = viewRef.current;
      view.targetYaw -= dx * 0.0032;
      view.targetPitch = clamp(view.targetPitch - dy * 0.0026, -PITCH_LIMIT, PITCH_LIMIT);
    };

    const onUp = (event: PointerEvent) => {
      setPointer(event.clientX, event.clientY);
      const drag = dragRef.current;
      if (!drag.active) return;
      drag.active = false;
      setDragging(false);
      canvas.releasePointerCapture?.(event.pointerId);
      if (drag.moved > DRAG_THRESHOLD || openRef.current) return;
      const id = pickRef.current?.() ?? null;
      if (id === 'robotSwitch') {
        toggleRobot();
        return;
      }
      if (id === 'computer' && !canUseComputer()) {
        // 断电时点电脑不开桌面，左下角的断电提示已经说明原因和出口
        return;
      }
      if (id === 'box' && boxUnlocked) {
        // 箱子已经开了：直接把它里面的东西铺出来，不再走密码面板
        audioRef.current?.boxOpen();
        setBoxLoot(true);
        return;
      }
      if (id) {
        openRef.current = id;
        setOpen(id);
        // 亲手点开屏幕 = 开机
        if (id === 'computer' && !computerOnRef.current) applyComputerPower(true);
      }
    };

    const onCancel = () => {
      dragRef.current.active = false;
      setDragging(false);
    };

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (openRef.current) closePanel();
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
    return () => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
    };
  }, [mounted, inside, closePanel, toggleRobot, applyComputerPower, boxUnlocked]);

  if (!mounted) return null;

  // 设备跑不动 WebGL 时，屋子就熄了：留一页还能读的清单，别让人对着黑屏
  if (phase === 'left') {
    return (
      <div className="room-root">
        <div className="room-dim">
          <article className="room-panel mono">
            <div className="room-panel-head">
              <span className="room-panel-tag">{copy.labels.computer}</span>
            </div>
            <h2>{copy.fallback.title}</h2>
            <p className="room-panel-lead">{copy.fallback.body}</p>
            <ul className="room-works">
              {works.map((item, index) => (
                <li key={`${item.title}-${index}`}><span>{pad(index + 1)}</span><strong>{item.title}</strong><em>{item.year}</em></li>
              ))}
            </ul>
            <ul className="room-works">
              {posts.map((item, index) => (
                <li key={`${item.title}-${index}`}><span>{pad(index + 1)}</span><strong>{item.title}</strong><em>{item.date.slice(0, 7)}</em></li>
              ))}
            </ul>
            <div className="room-actions">
              <a className="room-btn primary" href={`mailto:${email}`}>{panels.computer.adCta} ↗</a>
            </div>
          </article>
        </div>
      </div>
    );
  }

  const renderPanel = (id: HotspotId) => {
    switch (id) {
      case 'robot': {
        const powered = !breakerOff && roomState.power > POWER_CRITICAL;
        return (
          <>
            <h2>{panels.robot.heading}</h2>
            <dl className="room-meta">
              <div>
                <dt>MODEL</dt>
                <dd>{panels.robot.model}</dd>
              </div>
              <div>
                <dt>MAKER</dt>
                <dd>{panels.robot.maker}</dd>
              </div>
            </dl>
            <p className="room-panel-lead">{powered ? panels.robot.body : panels.robot.deadBody}</p>
            {powered && robotOn ? (
              <div className="room-actions">
                <button className="room-btn primary" type="button" onClick={talkToRobot}>{panels.robot.talk} ↗</button>
              </div>
            ) : (
              <div className="room-actions">
                <span className="room-status-off">{panels.robot.statusOff}</span>
              </div>
            )}
          </>
        );
      }
      case 'radio': {
        const stationInfo = panels.radio.stations[radioStation];
        return (
          <>
            <h2>{panels.radio.heading}</h2>
            <p className="room-panel-lead">{breakerOff ? panels.radio.noPower : panels.radio.body}</p>
            <div className="room-radio-set">
              <div className={`room-radio-cabinet${radioPowered ? '' : ' is-off'}`}>
                <div className="room-radio-screen">
                  {radioPowered ? (
                    <>
                      <span className="room-radio-freq">{stationInfo.freq}</span>
                      <span className="room-radio-unit">MHz</span>
                      <span className="room-radio-band">{locale === 'zh' ? '调频' : 'FM'}</span>
                    </>
                  ) : (
                    <span className="room-radio-freq is-dead">--.-</span>
                  )}
                </div>
                <div className="room-radio-scale" aria-hidden="true">
                  {panels.radio.stations.map((info, i) => (
                    <span key={info.freq} className={`room-radio-tick${radioPowered && radioStation === i ? ' on' : ''}`}>
                      <i />
                      <em>{info.freq}</em>
                    </span>
                  ))}
                </div>
                <div className="room-radio-lower">
                  <div className="room-radio-speaker" aria-hidden="true">
                    {Array.from({ length: 24 }).map((_, i) => <i key={i} />)}
                  </div>
                  <button
                    type="button"
                    className={`room-radio-switch${radioPowered ? ' on' : ''}`}
                    role="switch"
                    aria-checked={radioPowered}
                    aria-label={locale === 'zh' ? '收音机开关' : 'Radio power switch'}
                    disabled={breakerOff}
                    onClick={() => {
                      if (breakerOff) return;
                      if (radioPowered) {
                        audioRef.current?.powerOff();
                        setRadioPowered(false);
                        setRadioReturn(false);
                        window.setTimeout(() => setRadioReturn(true), 1500);
                      } else {
                        setRadioPowered(true);
                        setRadioReturn(false);
                        audioRef.current?.radio(radioStation, locale);
                      }
                    }}
                  >
                    <span className="room-radio-switch-track" aria-hidden="true"><i /></span>
                    <em>POWER</em>
                  </button>
                  <button
                    type="button"
                    className="room-radio-knob"
                    disabled={!radioPowered}
                    aria-label={locale === 'zh' ? '拧动旋钮换台' : 'Turn the dial to change station'}
                    onClick={() => {
                      const next = (((radioStation + 1) % 3) as RadioStation);
                      setRadioStation(next);
                      setRadioDial((d) => d + 1);
                      audioRef.current?.radio(next, locale);
                    }}
                  >
                    <span className="room-radio-knob-face" style={{ transform: `rotate(${radioDial * 50}deg)` }}>
                      <span className="room-radio-knob-mark" />
                    </span>
                  </button>
                </div>
                <p className="room-radio-tip">
                  {breakerOff
                    ? radioAutoOff
                      ? (locale === 'zh' ? '灯闪了两下，闸自己跳了。配电箱在马桶旁边。' : 'The lights blinked twice and the breaker went. The panel is beside the toilet.')
                      : (locale === 'zh' ? '闸是断的。' : 'The main is down.')
                    : radioPowered
                      ? (locale === 'zh' ? '点旋钮，拧到下一个台' : 'Tap the dial to turn to the next station')
                      : (locale === 'zh' ? '开关拨回去了。' : 'The switch is back down.')}
                </p>
              </div>
              {radioPowered ? <p className="room-radio-now">{stationInfo.label}</p> : null}
            </div>
            <ul className="room-signal">
              <li>
                {radioPowered
                  ? panels.radio.signal[radioStation === 0 ? 2 : radioStation === 1 ? 1 : 0]
                  : radioReturn
                    ? (locale === 'zh' ? '「……还在……」' : '"…still…"')
                    : '\u00A0'}
              </li>
            </ul>
          </>
        );
      }
      case 'tv':
        return (
          <>
            <h2>{panels.tv.heading}</h2>
            <p className="room-panel-lead">{panels.tv.body}</p>
            <p className="room-panel-note">{panels.tv.log}</p>
          </>
        );
      case 'newspaper':
        return (
          <>
            <h2>{panels.newspaper.headline}</h2>
            <dl className="room-meta">
              <div>
                <dt>{panels.newspaper.masthead}</dt>
                <dd>{panels.newspaper.date}</dd>
              </div>
            </dl>
            <div className="room-body">
              {panels.newspaper.body.map((line) => <p key={line}>{line}</p>)}
            </div>
          </>
        );
      case 'poster':
        return paperImages.poster ? <img className="room-focus-paper" src={paperImages.poster} alt={copy.labels.poster} /> : null;
      case 'photo':
        return (
          <>
            <h2>{panels.photo.heading}</h2>
            <img className="room-focus-photo" src="/room/photo-family-thumb.jpg" alt={copy.labels.photo} />
            <p className="room-panel-lead">{panels.photo.body}</p>
          </>
        );
      case 'notice':
        return paperImages.notice ? <img className="room-focus-paper" src={paperImages.notice} alt={copy.labels.notice} /> : null;
      case 'calendar':
        return paperImages.calendar ? <img className="room-focus-paper" src={paperImages.calendar} alt={copy.labels.calendar} /> : null;
      case 'toilet':
        return (
          <>
            <h2>{panels.toilet.heading}</h2>
            <p className="room-panel-lead">{panels.toilet.body}</p>
            <p className="room-panel-note">{panels.toilet.note}</p>
          </>
        );
      case 'farm':
        return paperImages.farm ? <img className="room-focus-paper" src={paperImages.farm} alt={copy.labels.farm} /> : null;
      case 'door':
        return (
          <>
            <h2>{panels.door.heading}</h2>
            <p className="room-panel-lead">{panels.door.body}</p>
          </>
        );
      case 'shelf': {
        const post = postIndex !== null ? posts[postIndex] : null;
        const indexed = posts.map((item, index) => ({ item, index }));
        const groups = [
          { title: panels.shelf.listTitle, entries: indexed.filter(({ item }) => item.category !== 'tech') },
          { title: panels.shelf.techTitle, entries: indexed.filter(({ item }) => item.category === 'tech') },
        ];
        return (
          <>
            <h2>{panels.shelf.heading}</h2>
            {post ? (
              <>
                <button className="room-back" type="button" onClick={() => setPostIndex(null)}>
                  ← {panels.shelf.back}
                </button>
                <p className="room-article-meta">{post.date} · {post.readingTime}</p>
                <div className="room-article">
                  <ArticleBlocks blocks={parseArticle(post.content)} />
                </div>
                <Link
                  className="room-article-link"
                  href={locale === 'en' ? `/en/posts/${post.slug}` : `/posts/${post.slug}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {locale === 'zh' ? '在浏览器里打开这篇 ↗' : 'Open this note in a new tab ↗'}
                </Link>
              </>
            ) : (
              <>
                <p className="room-panel-lead">{panels.shelf.body}</p>
                {posts.length === 0 ? (
                  <p className="room-panel-note">{panels.shelf.empty}</p>
                ) : (
                  <>
                    {groups.map((group) => group.entries.length === 0 ? null : (
                      <div key={group.title}>
                        <p className="room-panel-note">{group.title} · {group.entries.length}</p>
                        <ul className="room-works room-works-btn">
                          {group.entries.map(({ item, index }) => (
                            <li key={`${item.title}-${index}`}>
                              <button type="button" onClick={() => setPostIndex(index)}>
                                <span>{pad(index + 1)}</span>
                                <strong>{item.title}</strong>
                                <em>{item.date.slice(0, 7)}</em>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </>
                )}
                <p className="room-tucked">{panels.shelf.tucked}</p>
              </>
            )}
          </>
        );
      }
      case 'diary':
        return (
          <>
            <h2>{panels.diary.heading}</h2>
            <p className="room-panel-lead">{panels.diary.byline}</p>
            <ul className="room-diary">
              {panels.diary.entries.map((entry) => (
                <li key={entry.date}>
                  <span>{entry.date}</span>
                  <p>{entry.text}</p>
                </li>
              ))}
            </ul>
            <p className="room-lastpage">{panels.diary.lastPage}</p>
          </>
        );
      case 'box': {
        return (
          <>
            <h2>{panels.box.heading}</h2>
            <p className="room-panel-lead">{panels.box.body}</p>
            <div className={`room-lock${boxShake ? ' shake' : ''}`}>
              <div className="room-lock-slots" aria-label={panels.box.prompt}>
                {[0, 1, 2, 3].map((index) => (
                  <span key={index} className={code[index] ? 'filled' : ''}>{code[index] || '·'}</span>
                ))}
              </div>
              <p className="room-lock-hint">{panels.box.hint}</p>
              <div className="room-keypad">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                  <button key={digit} type="button" onClick={() => pressDigit(digit)}>{digit}</button>
                ))}
                <button className="room-keypad-clear" type="button" onClick={() => { setCode(''); setBoxError(false); }}>{panels.box.cleared}</button>
                <button type="button" onClick={() => pressDigit('0')}>0</button>
                <button className="room-keypad-open" type="button" onClick={submitCode}>{panels.box.open}</button>
              </div>
              {boxError && <p className="room-lock-error">{panels.box.wrong}</p>}
            </div>
            <p className="room-panel-note">{panels.box.tag}</p>
          </>
        );
      }
      case 'stove':
        return (
          <>
            <h2>{panels.stove.heading}</h2>
            <p className="room-panel-lead">{panels.stove.body}</p>
            <p className="room-panel-note">{panels.stove.log}</p>
          </>
        );
      case 'window':
        return (
          <>
            <h2>{panels.window.heading}</h2>
            <p className="room-panel-lead">{panels.window.body}</p>
            <p className="room-sighting">{roomState.power <= POWER_CRITICAL ? panels.window.darkSighting : panels.window.sighting}</p>
            <p className="room-panel-note">{panels.window.marks}</p>
          </>
        );
      case 'ladder':
        return (
          <>
            <h2>{panels.ladder.heading}</h2>
            <p className="room-panel-lead">{panels.ladder.body}</p>
            <p className="room-panel-note">{panels.ladder.note}</p>
          </>
        );
      case 'breaker':
        return (
          <>
            <h2>{panels.breaker.heading}</h2>
            <p className="room-panel-lead">{panels.breaker.body}</p>
            <p className="room-panel-note">{panels.breaker.note}</p>
            <div className={`room-breaker${breakerOff ? ' is-off' : ''}`}>
              <button
                type="button"
                className="room-breaker-lever"
                role="switch"
                aria-checked={!breakerOff}
                aria-label={panels.breaker.mainLabel}
                onClick={() => {
                  audioRef.current?.breaker();
                  if (breakerOff) {
                    setWorldState({ breaker: 'on' });
                    recordRoomEvent('control', 'breaker', { zh: '把总闸推上去了。', en: 'Pushed the main breaker back up.' });
                  } else {
                    setWorldState({ breaker: 'off' });
                    recordRoomEvent('control', 'breaker', { zh: '把总闸拉了下来。', en: 'Pulled the main breaker down.' });
                  }
                }}
              >
                <span className="room-breaker-arm" aria-hidden="true" />
              </button>
              <div className="room-breaker-text">
                <p className="room-breaker-name">{panels.breaker.mainLabel}</p>
                <p className="room-breaker-state">{breakerOff ? panels.breaker.mainOff : panels.breaker.mainOn}</p>
              </div>
            </div>
            <div className="room-charge">
              <div className="room-qr-image">
                <img src="/wechat-qr.jpg" alt={panels.breaker.qrAlt} />
              </div>
              <button
                className={`room-btn ${chargesLeft > 0 ? 'primary' : ''}`}
                type="button"
                disabled={chargesLeft === 0}
                onClick={() => { chargeByFollowing(); }}
              >
                {chargesLeft > 0
                  ? `↗ ${panels.breaker.signal} · ${panels.breaker.signalProgress.replace('{used}', String(chargesUsed)).replace('{total}', String(MAX_FOLLOW_CHARGES))}`
                  : `✓ ${panels.breaker.signalProgress.replace('{used}', String(chargesUsed)).replace('{total}', String(MAX_FOLLOW_CHARGES))}`}
              </button>
            </div>
            <div className="room-beacon">
              <button
                className="room-btn"
                type="button"
                onClick={async () => {
                  const link = roomBeaconLink();
                  if (!link) return;
                  try {
                    await navigator.clipboard.writeText(link);
                    setBeaconCopied(true);
                    window.setTimeout(() => setBeaconCopied(false), 1800);
                  } catch {
                    /* 复制不了就算了，不额外说话 */
                  }
                }}
              >
                {beaconCopied ? `✓ ${panels.breaker.beaconCopied}` : `⧉ ${panels.breaker.beacon}`}
              </button>
            </div>
          </>
        );
      case 'cache': {
        const sealed = roomState.world.cache !== 'open';
        const hasKey = roomState.world.safe === 'open' && roomState.world.key === 'held';
        const untouched = roomState.world.seed === 'packet';
        return (
          <>
            <h2>{panels.cache.heading}</h2>
            <p className="room-panel-lead">{sealed ? panels.cache.sealed : untouched ? panels.cache.opened : panels.cache.emptied}</p>
            {sealed ? (
              hasKey ? (
                <div className="room-actions">
                  <button className="room-btn primary" type="button" onClick={openCache}>{panels.cache.action}</button>
                </div>
              ) : (
                <p className="room-panel-note">{panels.cache.noKey}</p>
              )
            ) : (
              <>
                {untouched ? (
                  <div className="room-cache-items">
                    <figure className="room-cache-item"><Water /></figure>
                    <figure className="room-cache-item"><Seeds /></figure>
                  </div>
                ) : null}
                {untouched ? <p className="room-panel-note">{panels.cache.taken}</p> : null}
              </>
            )}
          </>
        );
      }
      case 'sill': {
        const stage = plantStage(roomState);
        const planted = roomState.world.seed === 'planted';
        const line = panels.sill.growing[Math.min(panels.sill.growing.length - 1, Math.max(0, stage - 1))];
        return (
          <>
            <h2>{panels.sill.heading}</h2>
            <p className="room-panel-lead">{planted ? line : panels.sill.empty}</p>
            {planted ? null : roomState.world.seed === 'packet' ? (
              <div className="room-actions">
                <button className="room-btn primary" type="button" onClick={plantSeed}>{panels.sill.action}</button>
              </div>
            ) : (
              <p className="room-panel-note">{panels.sill.noSeed}</p>
            )}
          </>
        );
      }
      case 'floodMark':
        return (
          <>
            <h2>{panels.floodMark.heading}</h2>
            <p className="room-panel-lead">{panels.floodMark.body}</p>
            <p className="room-panel-note">{panels.floodMark.note}</p>
          </>
        );
      default:
        return null;
    }
  };

  return createPortal(
    <div className={`room-root${dragging ? ' dragging' : ''}`} role="application" aria-label={locale === 'en' ? '3088, a sealed room' : '3088，一间封闭的屋子'}>
      <canvas ref={canvasRef} className="room-canvas" />
      <div className="room-lens" aria-hidden="true" />

      {inside && (
        <>
          <div className={`room-hud mono${carried.length > 0 ? ' has-pocket' : ''}`}>
            <span>{copy.hud.sector}</span>
            <div className="room-hud-tools">
              <span className={`room-power${breakerOff ? ' critical' : roomState.power <= POWER_CRITICAL ? ' critical' : roomState.power <= POWER_LOW ? ' low' : ''}`}>
                {copy.hud.power} {Math.round(roomState.power)}%{breakerOff ? ` · ${copy.hud.breakerOff}` : roomState.power <= POWER_CRITICAL ? ` · ${copy.hud.criticalPower}` : roomState.power <= POWER_LOW ? ` · ${copy.hud.lowPower}` : ''}
              </span>
              <span className="room-hud-hint">{copy.hud.hint}</span>
              {carried.length > 0 && (
                <span className="room-pocket" title={carried.map((item) => `${item.label} · ${item.use}`).join('\n')}>
                  <span className="room-pocket-label">{copy.hud.pocket}</span>
                  {carried.map((item) => (
                    <span className="room-pocket-item" key={item.id} title={item.use}>{item.label}</span>
                  ))}
                </span>
              )}
              {musicPlaying && musicTitle && (
                <span className="room-music-chip" title={musicTitle}>
                  <i aria-hidden="true" />
                  {musicTitle}
                </span>
              )}
              <span className={`room-count${found.length >= total ? ' complete' : ''}`}>{copy.hud.found} {found.length}/{total}</span>
              <button className="room-sound" type="button" onClick={() => setSceneHistoryOpen(true)}>{panels.scene.open}</button>
              <button className="room-sound" type="button" onClick={toggleMute} aria-pressed={!muted}>
                <i aria-hidden="true" className={muted ? 'off' : ''} />
                {muted ? copy.hud.muted : copy.hud.sound}
              </button>
              <Link className="room-lang" href={otherHref} hrefLang={locale === 'en' ? 'zh-CN' : 'en'} prefetch={false}>
                {locale === 'en' ? '中文' : 'EN'}
              </Link>
            </div>
          </div>
          {hover && !open && (
            <div className="room-prompt mono">
              <i aria-hidden="true" />
              <span>{hover === 'computer' && (breakerOff || roomState.power <= POWER_CRITICAL)
                ? copy.labels.computerDead
                : hover === 'computer' && !roomState.world.computerOn
                  ? copy.labels.computerOff
                  : hover === 'robot' && (!roomState.robotOn || breakerOff || roomState.power <= POWER_CRITICAL)
                    ? copy.labels.robotDead
                    : copy.labels[hover]}</span>
              <em>{copy.hover}</em>
            </div>
          )}
          {!open && <div className="room-mobile-hint mono">{copy.hud.hint}</div>}
          {robotOn && robotLine && !open && roomState.power > POWER_CRITICAL && (
            <div className="room-robot-line mono" role="status">
              <i aria-hidden="true" />
              <span>{robotLine}</span>
              <button type="button" onClick={talkToRobot}>{panels.robot.talk} ↗</button>
            </div>
          )}
          {!open && (
            <button
              className="room-mobile-chat"
              type="button"
              onClick={() => {
                if (!robotOn) { setAskRobotOn(true); return; }
                talkToRobot();
              }}
            >
              <i aria-hidden="true" />
              {robotOn ? (locale === 'zh' ? '和 P-9 说话' : 'Talk to P-9') : (locale === 'zh' ? '唤醒 P-9' : 'Wake P-9')}
            </button>
          )}
          {askRobotOn && (
            <div className="room-confirm" role="dialog" aria-modal="true" aria-label={copy.hud.robotConfirm}>
              <div className="room-confirm-card mono">
                <h3>{copy.hud.robotConfirm}</h3>
                <div className="room-actions">
                  <button
                    className="room-btn primary"
                    type="button"
                    onClick={() => {
                      setAskRobotOn(false);
                      robotOnRef.current = true;
                      setRobotOn(true);
                      recordRoomEvent('control', 'robot.power', { zh: 'P-9 开机了。', en: 'P-9 was switched on.' });
                      sayRobotLine(panels.robot.wake);
                    }}
                  >
                    {copy.hud.confirm}
                  </button>
                  <button className="room-btn" type="button" onClick={() => setAskRobotOn(false)}>{copy.hud.cancel}</button>
                </div>
              </div>
            </div>
          )}

          {sceneNotice && !sceneHistoryOpen && (
            <div className="room-scene-notice mono" role="status">{sceneNotice}</div>
          )}

          {sceneHistoryOpen && (
            <div className="room-confirm" role="dialog" aria-modal="true" aria-label={panels.scene.open}>
              <div className="room-confirm-card room-scene-card mono">
                <h3>{panels.scene.open}</h3>
                <p className="room-panel-note">{panels.scene.hint}</p>
                {layoutState.versions.length === 0 ? (
                  <p>{panels.scene.empty}</p>
                ) : (
                  <>
                    <ul className="room-scene-list">
                      {layoutState.versions.map((item) => (
                        <li
                          key={item.id}
                          className={`room-scene-item${item.id === layoutState.activeId ? ' active' : ''}`}
                          role="button"
                          tabIndex={0}
                          title={panels.scene.pickHint}
                          onClick={() => selectScene(item.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectScene(item.id); }
                          }}
                        >
                          <span>{versionLabel(layoutState, item)}</span>
                          <span>{item.note || item.objects.map((obj) => obj.text || obj.kind).join(' · ')}</span>
                          <span>{item.draw.toFixed(1)}%/h</span>
                        </li>
                      ))}
                    </ul>
                    {!layoutState.activeId && <p className="room-panel-note">{panels.scene.reverted}</p>}
                    <details className="room-scene-source">
                      <summary>{panels.scene.source}</summary>
                      <pre>{layoutState.versions.find((item) => item.id === layoutState.activeId)?.source ?? ''}</pre>
                    </details>
                  </>
                )}
                <div className="room-actions">
                  <button className="room-btn primary" type="button" onClick={() => selectScene(layoutState.versions[0]?.id ?? null)} disabled={layoutState.versions.length === 0 || layoutState.activeId === layoutState.versions[0]?.id}>{panels.scene.redo}</button>
                  <button className="room-btn" type="button" onClick={() => selectScene(null)} disabled={!layoutState.activeId}>{panels.scene.original}</button>
                  <button className="room-btn" type="button" onClick={() => setSceneHistoryOpen(false)}>{copy.hud.cancel}</button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* 桌面一直挂着，只是平时把画面藏起来：P-9 的操作立刻真的执行，用户点开就能看到结果 */}
      <RoomDesktop
        hidden={open !== 'computer'}
        locale={locale}
        brand={brand}
        email={email}
        works={works}
        posts={posts}
        profile={profile}
        roomState={roomState}
        muted={muted}
        onClose={closePanel}
        onRunRobot={runRobotScript}
      />
      {open && open !== 'computer' ? (
        <div className="room-dim" onClick={closePanel}>
          {PAPER_IDS.indexOf(open) >= 0 ? (
            <div className="room-focus-paper-wrap" onClick={(event) => event.stopPropagation()}>
              <button className="room-panel-close" type="button" onClick={closePanel} aria-label={locale === 'en' ? 'Close' : '关闭'}>×</button>
              {renderPanel(open)}
            </div>
          ) : (
            <div className="room-focus-text room-panel mono" onClick={(event) => event.stopPropagation()}>
              <button className="room-panel-close" type="button" onClick={closePanel} aria-label={locale === 'en' ? 'Close' : '关闭'}>×</button>
              {renderPanel(open)}
            </div>
          )}
        </div>
      ) : null}
      {boxLoot ? <BoxContents locale={locale} onClose={() => setBoxLoot(false)} /> : null}
    </div>,
    document.body,
  );
}
