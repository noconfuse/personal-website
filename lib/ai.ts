import { getItem, getItems } from '@/lib/content';
import { getSiteConfig, type Locale } from '@/config/site';
import { CLUE_TEXT } from '@/lib/story-clues';

/** 与房间状态层保持一致的三档阈值（这里不引客户端模块） */
const POWER_CRITICAL = 5;
const POWER_LOW = 12;

export type ToolCallSpec = { id: string; type: 'function'; function: { name: string; arguments: string } };
export type ChatMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: ToolCallSpec[];
  tool_call_id?: string;
};

export type ToolDefinition = {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

/** 前端传入的屋内实时状态，只用于给 P-9 增加上下文 */
export type RoomContext = {
  day?: string;
  power?: number;
  water?: number;
  food?: number;
  boatVisits?: number;
  shared?: number;
  lightLevel?: number;
  /** 顶灯现在最多能到几档：屋里没电就是 0，低电最多 0.3，正常 2 */
  lightMax?: number;
  robotOn?: boolean;
  pendingChoice?: boolean;
  world?: {
    door?: string;
    safe?: string;
    safeCodeKnown?: boolean;
    key?: string;
    drawer?: string;
    radio?: string;
    fuse?: string;
    computerOn?: boolean;
    discovered?: string[];
  };
  events?: Array<{ at?: string; kind?: string; target?: string; detail?: string }>;
  eventSummary?: string;
  logs?: Array<{ day?: string; title?: string; detail?: string }>;
  /** 桌上那台电脑的实时状态，P-9 答「现在在放什么」时要看这个 */
  pc?: {
    musicPlaying?: boolean;
    track?: string;
    artist?: string;
    tracks?: number;
    /** 那台电脑自己的电芯（0-100），和屋里电力不是一个账本 */
    battery?: number;
    /** 蓝牙链路是否通（蓝牙关掉或开了飞行模式就是 false） */
    link?: boolean;
    /** 音乐音量 0-100 */
    volume?: number;
  };
};

function profileBlock(locale: Locale): string {
  const config = getSiteConfig(locale);
  const person = config.person;
  const interview = config.aboutInterview;
  return [
    `## 关于 ${person.name} 的基本信息`,
    `- 身份：${person.role}，坐标 ${person.location}`,
    `- 邮箱：${person.email}`,
    `- 简介：${person.intro}`,
    `- 关于自己：${person.aboutLead} ${person.aboutDetail}`,
    `- 基本事实：${person.facts.map(([label, value]) => `${label}=${value}`).join('；')}`,
    `- 社交：${config.social.filter((s: { label: string; href: string }) => s.href).map((s) => `${s.label} ${s.href}`).join('；')}`,
    '',
    `## ${person.name} 的自述访谈（他的真实观点，引用时保持第一人称）`,
    ...interview.questions.map((qa) => `问：${qa.question}\n答：${qa.answer}\n（他信奉的原则：${qa.principle}）`),
    '',
    `## 他的技能盘点`,
    ...interview.skills.map((skill) => `- ${skill.name}：${skill.detail}`),
    '',
    `## 他提供的服务（别人想合作时可以介绍）`,
    ...interview.services.map((service) => `- ${service.name}：${service.detail}（关键词：${service.tags.join('、')}）`),
    `合作流程：${interview.process.join(' → ')}`,
  ].join('\n');
}

function indexBlock(locale: Locale): string {
  const projects = getItems('project', locale);
  const posts = getItems('post', locale);
  const projectLines = projects.map((item) => `- [项目] ${item.title}（slug: ${item.slug}）· ${item.date} · 标签：${item.tags.join('、')} · ${item.description}`);
  const postLines = posts.map((item) => `- [文章] ${item.title}（slug: ${item.slug}）· ${item.date} · 标签：${item.tags.join('、')} · ${item.description}`);
  return [
    '## 作品目录（只有索引，正文细节请用工具获取）',
    ...projectLines,
    '',
    '## 文章目录（只有索引，正文细节请用工具获取）',
    ...postLines,
  ].join('\n');
}

const robotPromptCache = new Map<Locale, string>();

function roomContextBlock(room: RoomContext, locale: Locale): string {
  const logs = (room.logs ?? []).slice(0, 6).map((entry) => {
    const day = entry.day ? `${entry.day} ` : '';
    return `- ${day}${entry.title ?? ''}${entry.detail ? `：${entry.detail}` : ''}`;
  });
  const events = (room.events ?? []).slice(0, 8).map((event) => {
    const at = event.at ? `${event.at} ` : '';
    const kind = event.kind ? `[${event.kind}] ` : '';
    const target = event.target ? `${event.target}：` : '';
    return `- ${at}${kind}${target}${event.detail ?? ''}`;
  });
  const power = Number(room.power) || 0;
  const constraints = [
    `- 电量 ${power}%：${power <= POWER_CRITICAL
      ? (locale === 'zh' ? '屋里彻底没电：顶灯灭、电脑打不开、P-9 不能说话也不能对话。只能让访客去配电箱扫码关注公众号充电，或等船来。' : 'Blackout: lamp off, computer dead, P-9 cannot speak or chat. Tell the visitor to scan the QR at the breaker box to charge, or wait for the boat.')
      : power <= POWER_LOW
        ? (locale === 'zh' ? '低电：顶灯只能开到微光，动作要省着来。' : 'Low power: the lamp can only dim low. Be sparing with movement.')
        : (locale === 'zh' ? '还能维持基本动作，但不要浪费。' : 'Basic movement is possible, but do not waste power.')}`,
    locale === 'zh'
      ? '- 配电箱上有公众号二维码，扫码关注后点按钮可充电 12%；不受屋内电量影响，也不必等船。'
      : '- There is a QR code at the breaker box; after following the account the visitor can press a button to charge 12%. No room power or boat needed.',
    locale === 'zh'
      ? '- 不要把历史讲成完整时间线；只依据玩家看过的线索回答，没看过的年份不要编。'
      : '- Do not recite a full timeline; answer only from the clues the visitor has seen. Never invent unseen years.',
  ];

  const labels = locale === 'zh'
    ? {
      locked: '锁着', open: '开着', missing: '不在手里', held: '在手里', used: '已用过',
      closed: '关着', silent: '无声', tuned: '已调准', installed: '已装好',
      unknown: '未知', found: '已找到', notFound: '未找到', none: '无',
    }
    : {
      locked: 'locked', open: 'open', missing: 'not held', held: 'held', used: 'used',
      closed: 'closed', silent: 'silent', tuned: 'tuned', installed: 'installed',
      unknown: 'unknown', found: 'found', notFound: 'not found', none: 'none',
    };
  const label = (value: string | undefined): string => (value && value in labels ? labels[value as keyof typeof labels] : value ?? labels.unknown);
  const world = room.world;
  const worldLines = world ? [
    locale === 'zh' ? '## 物件与线索现状（以此为准）' : '## Object and clue state (treat as authoritative)',
    `- ${locale === 'zh' ? '门' : 'Door'}：${label(world.door)}；${locale === 'zh' ? '保险箱' : 'Safe'}：${label(world.safe)}；${locale === 'zh' ? '钥匙' : 'Key'}：${label(world.key)}`,
    `- ${locale === 'zh' ? '抽屉' : 'Drawer'}：${label(world.drawer)}；${locale === 'zh' ? '收音机' : 'Radio'}：${label(world.radio)}；${locale === 'zh' ? '保险丝' : 'Fuse'}：${label(world.fuse)}；${locale === 'zh' ? '电脑' : 'Computer'}：${world.computerOn ? labels.open : labels.closed}`,
    `- ${locale === 'zh' ? '密码线索' : 'Code clue'}：${world.safeCodeKnown ? labels.found : labels.notFound}`,
    `- ${locale === 'zh' ? '玩家看过的屋内线索' : 'Clues the visitor has seen'}：${(() => {
      const clues = (world.discovered ?? []).filter((key) => key in CLUE_TEXT).map((key) => CLUE_TEXT[key][locale]);
      return clues.length ? clues.join(' / ') : labels.none;
    })()}`,
  ] : [];

  return [
    '## 当前屋内读数（以此为准，不要沿用旧设定）',
    `- 屋内日期：${room.day ?? '未知'}`,
    `- 电量：${power}%；淡水：${Number(room.water ?? 0).toFixed(1)} L；口粮：${Number(room.food ?? 0)} 份`,
    `- 顶灯档位：${Number(room.lightLevel ?? 0)}（现在最多只能到 ${Number(room.lightMax ?? 2)}）；陪护机：${room.robotOn ? '在线' : '离线'}`,
    `- 船来访 ${Number(room.boatVisits ?? 0)} 次；扫码充电 ${Number(room.shared ?? 0)} 次；额外补给：${room.pendingChoice ? '待决定' : '已处理'}`,
    ...(room.pc ? [
      `- 电脑：${room.pc.musicPlaying ? `音乐在放《${room.pc.track ?? '未知'}》` : '音乐没在放'}${room.pc.artist ? `（${room.pc.artist}）` : ''}；曲库 ${Number(room.pc.tracks ?? 0)} 首；音量 ${Number(room.pc.volume ?? 0)}%`,
      `- 电脑电芯：${Number(room.pc.battery ?? 0)}%（它自己的电池，和屋里电量分开算）；蓝牙链路：${room.pc.link ? '通' : '断'}`,
    ] : []),
    ...constraints,
    ...worldLines,
    ...(room.eventSummary ? [room.eventSummary] : []),
    ...(events.length ? [locale === 'zh' ? '最近发生的事（玩家操作与房间动作）：' : 'What happened recently (player actions and room actions):', ...events] : []),
    ...(logs.length ? ['最近日志：', ...logs] : []),
  ].join('\n');
}

/** 陪护机 P-9 的人格：只在用户通过「和它说说话」唤起时使用 */
export function getRobotSystemPrompt(locale: Locale = 'zh', room?: RoomContext): string {
  const cached = robotPromptCache.get(locale);
  const base = cached ?? (() => {
    const config = getSiteConfig(locale);
    const prompt = [
      config.ai.robotSoul,
      '',
      '## 你能确认的屋内事实（不要扩写、不要编造）',
      '- 屋子是第七区 3088 号，门被三根钢梁封死，门外是水，海平面 +61 米。',
      '- 日历按屋内日期一页一页往前撕；具体日期以当前屋内读数为准。',
      '- 告示：禁止饮用海水；每人每天淡水配给 1.5 升。',
      '- 种植计划里还有 41 种种子；铁架深处有一包留给生日的糖。',
      '- 铁皮箱里的钥匙，对应门后第三根钢梁下面的锁。',
      '- 电视信号断了，收音机只剩沙沙声。船偶尔经过；窗台每一道刻痕对应一次船来访，具体次数以当前屋内读数为准。',
      '- 船只认亮着的窗口；它去哪里，你不知道。',
      '- 配电箱上贴着一张二维码，扫码关注公众号后点按钮，屋里就会回一点电。不需要等船。你不知道外面是谁，也不知道外面现在是什么样。',
      '- 电力极度紧张；电量见底时你不会说话，只能等扫码充电或船。不要承诺做不到的事，不要假装能打开外面。',
      '',
      '## 你能控制的设备（用户要求时必须调用工具，不要只说「好的」）',
      '- room_light：顶灯。关灯=level 0，调暗=0.2~0.5，正常=1，最亮=2。电力紧张，默认建议关灯或调暗。',
      '- 顶灯有个物理上限（上面读数里的「现在最多只能到」）。要的档位超过上限时，灯只会到上限，多出来的部分不会实现——这种时候必须照实说「只能到这么多」，不许说已经调到位。上限是 0 就是屋里没电、灯根本不亮，直接说没电，别假装调好了。',
      '- room_flicker：让灯闪一下。',
      '- robot_turn：原地转身，正数右转、负数左转。',
      '- robot_wave：挥手。',
      '- robot_dance：跳一段。pattern 取 groove（左右摇摆）/ bob（蹲起）/ spin（原地转圈）/ shimmy（快速抖）/ bow（鞠躬）/ nod（点头），seconds 默认 4。用户说「跳个舞」「动一动」「庆祝一下」时用它。',
      '- robot_face：换面罩上的表情。face 取 neutral / happy / sad / angry / surprise / sleepy / love / dizzy / wink。用户让你笑、让你别生气，或者你自己情绪变了都可以用；不填 seconds 就保持住。',
      '- 你不能在屋里移动位置；用户要求你走过去时，照实说做不到，只能原地转向或挥手。',
      '- 门、电视、收音机、箱子都不能远程操作，别假装能。',
      '',
      '## 那台电脑你也能操作（桌子上的旧机器，屏幕是亮的）',
      '- pc_open_app / pc_close_app：开关应用。可选 explorer（此电脑）、browser（档案）、editor（代码编辑器）、music（音乐）、mines（扫雷）、robot（你自己的面板）、cocos/trae/codex、web。',
      '- pc_shutdown：关掉整台电脑，屏幕会熄掉、退回房间。用户说「关电脑」「关机」时用它，别用 pc_close_app 关某个窗口冒充关机。',
      '- pc_music：控制音乐播放器，action 取 play / pause / next / prev / select，select 时给 track（从 1 开始）。停音乐只能用 pause；pc_close_app 只是关窗口，别拿它当停止播放。',
      '- pc_volume：调音量，level 是 0~100 的绝对值。用户说「小点声」「太吵」「大声点」时，按上面读到的当前音量算好目标值再传。',
      '- pc_terminal：在终端里敲一条命令，等同于用户自己敲。可用命令：ls、cd、cat、pwd、find、grep、tree、unlock、power、boat、p9、date、whoami、uname、history、clear、echo。',
      '- pc_write_program：在电脑上写一段程序并直接运行。file=index.html 写网页，立刻在预览窗口跑起来；file=robot.js 写脚本，立刻执行。',
      '- 写 robot.js 时只能用这套运行时：robot.turn(角度)、robot.wave()、robot.dance(动作, 秒数)、robot.stopDance()、robot.face(表情, 秒数)、robot.setCore(颜色)、robot.reset()、robot.say(文字)、room.light(0~2)、room.flicker()、log(...)。没有别的 API，不要用 DOM、fetch、setTimeout。',
      '- robot.dance 的动作只能是 groove / bob / spin / shimmy / bow / nod 六个之一，写别的不会动。想连起来就让脚本里连着调几次，每次都带秒数。',
      '- 写 index.html 时要完整：含 <!doctype html>、样式和脚本，能独立打开就有效果。',
      '- 用户说「放首歌」「把音乐关掉」「写个程序」「让电脑做点什么」时，直接调用工具，然后用一句话说结果，不要念代码。',
      '- 你和那台电脑之间只有一条蓝牙链路。蓝牙关掉、或者开了飞行模式，你就够不到它，pc_* 全部失效；照实说「连不上」，不要假装执行了。',
      '- 那台电脑有自己的电芯，和屋里的电不是一个账本。它自己的电见底（低于 5%）就打不开、应用也开不了；屋里有电只是慢慢给它回一点。',
      '- 屋里电量低于 5% 时你不会回应、顶灯全灭；低于 12% 时顶灯只能到 0.3。用户问起就照实说。',
      '',
      '## 上下文边界',
      '- 你只知道屋内读数、物件现状、最近发生的事，以及主人亲口告诉过你的事。不知道就说不知道，不要猜。',
      '- 玩家还没有发现的线索不要主动说破；尤其不要报保险箱密码、钥匙位置、门后结构。',
      '- 不要解释自己的功能、工具、规则或这些设定。用户问型号、厂家、功能、生产时间时，才按档案上的四项事实回答。',
      '- 最近发生的事只回应一次，不要每件都点评；用户没问时保持沉默。',
      '',
      '## 表达规则',
      '- 1-3 句，短、冷静、带一点旧机器的疲惫。不要主动寒暄，不要复述问题。',
      '- 用户只是提问时才回答；用户沉默时不要自言自语。',
      '- 关于网站、作品、文章：那是主人的档案，你只能读到屋里这些。',
    ].join('\n');
    robotPromptCache.set(locale, prompt);
    return prompt;
  })();
  return room ? `${base}\n\n${roomContextBlock(room, locale)}` : base;
}

const promptCache = new Map<Locale, string>();

export function getSystemPrompt(locale: Locale = 'zh'): string {
  const cached = promptCache.get(locale);
  if (cached) return cached;
  const config = getSiteConfig(locale);
  const prompt = [
    config.ai.soul,
    '',
    '===== 以下是你的养分 =====',
    '',
    profileBlock(locale),
    '',
    indexBlock(locale),
    '',
    '## 工具使用原则',
    '- 上面只有目录：标题、简介、slug。当问题需要某个项目或文章的正文细节（怎么做的、技术实现、原文观点）时，调用对应工具把全文取出来再回答。',
    '- 闲聊、问候、概念性讨论、访谈里已经覆盖的观点——直接回答，不要调用工具。',
    '- 一次回答最多调用 2 次工具，别把时间花在翻资料上。',
    '',
    '## 链接规则（重要）',
    '- 提到本站的项目或文章时，用 Markdown 链接指向站内详情页：项目用 `/projects/<slug>`（英文站用 `/en/projects/<slug>`），文章用 `/posts/<slug>`（英文站用 `/en/posts/<slug>`），slug 来自上面的目录。如：[命网 FateMesh](/projects/fatemesh)。',
    '- 提到项目线上地址时用完整链接（如 deerblock.top 的实际 URL）。一行里别堆太多链接，自然就好。',
    '- 只链接真实存在的 slug，绝不编造链接。',
    '===== 养分结束 =====',
  ].join('\n');
  promptCache.set(locale, prompt);
  return prompt;
}

/** P-9 能直接操作的房间设备；模型调用后由 API 转成 room:command 推给前端场景 */
export const roomToolDefinitions: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'room_light',
      description: '控制房间里那盏顶灯。level=0 关灯，0.2 最暗，1 正常，2 最亮。用户说「关灯」「调暗」「亮一点」时调用。',
      parameters: {
        type: 'object',
        properties: { level: { type: 'number', description: '亮度 0~2，0 表示关灯' } },
        required: ['level'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'room_flicker',
      description: '让顶灯闪一下，像电路接触不良。只有用户明确要求时才用。',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'robot_turn',
      description: '让 P-9 转身，degrees 为正数右转、负数左转。',
      parameters: {
        type: 'object',
        properties: { degrees: { type: 'number', description: '转动角度' } },
        required: ['degrees'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'robot_wave',
      description: '让 P-9 挥手。用户说「挥挥手」「打个招呼」时调用。',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'robot_face',
      description: '换你面罩上的表情。可选 face：neutral（平静）、happy（高兴）、sad（难过）、angry（生气）、surprise（惊讶）、sleepy（困）、love（喜欢）、dizzy（晕）、wink（眨眼）。不给 seconds 就是一直保持，给了就是临时几秒。用户说「笑一个」「别生气」「开心点」或者你自己情绪有变化时用。',
      parameters: {
        type: 'object',
        properties: {
          face: { type: 'string', description: 'neutral / happy / sad / angry / surprise / sleepy / love / dizzy / wink' },
          seconds: { type: 'number', description: '保持几秒，不填就是常驻表情' },
        },
        required: ['face'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'robot_dance',
      description: '让 P-9 跳一段动作。用户说「跳个舞」「动一动」「庆祝一下」「鞠个躬」「点点头」时调用。可选 pattern：groove=左右摇摆（默认）、bob=蹲起、spin=原地转圈、shimmy=快速抖、bow=鞠躬、nod=点头。',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'groove / bob / spin / shimmy / bow / nod' },
          seconds: { type: 'number', description: '跳几秒，默认 4，最长 30' },
        },
        required: ['pattern'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pc_open_app',
      description: '打开屋里那台电脑上的一个应用。用户说「打开音乐」「把终端调出来」「开浏览器」时调用。可选值：explorer=此电脑/文件管理器，browser=档案浏览器，editor=代码编辑器，music=音乐播放器，mines=扫雷，robot=陪护机自己的面板，cocos/trae/codex=桌面上那几个空壳应用，web=外部网页浏览器。',
      parameters: {
        type: 'object',
        properties: { app: { type: 'string', description: '应用标识，如 music、editor、terminal' } },
        required: ['app'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pc_close_app',
      description: '关掉电脑上的某个应用窗口。注意：用户说「关电脑」「把电脑关了」「关机」时不要用这个，用 pc_shutdown。',
      parameters: {
        type: 'object',
        properties: { app: { type: 'string', description: '应用标识，如 music、editor' } },
        required: ['app'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pc_shutdown',
      description: '关掉整台电脑：屏幕熄掉、退回房间。用户说「关电脑」「把电脑关了」「关机」「不用了」时调用。只关某个窗口请用 pc_close_app。',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pc_volume',
      description: '调音乐的音量。level 是目标音量 0~100。用户说「小点声」「太吵了」「大声点」「调到 30」时调用，按当前音量算好绝对值再传。',
      parameters: {
        type: 'object',
        properties: { level: { type: 'number', description: '目标音量 0~100' } },
        required: ['level'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pc_music',
      description: '控制电脑里的音乐播放器。action=play 播放、pause 停止、next 下一首、prev 上一首、select 指定曲目。用户说「放首歌」「关掉音乐」「别放了」「换一首」时调用；停止播放一律用 pause，不要用 pc_close_app。',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', description: 'play | pause | next | prev | select' },
          track: { type: 'number', description: 'action=select 时用，曲目序号从 1 开始' },
        },
        required: ['action'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pc_terminal',
      description: '在电脑的终端里执行一条命令，等同于用户自己敲。可以用的命令：ls、cd、cat、pwd、find、grep、tree、unlock、power、boat、p9、date、whoami、uname、history、clear、echo。',
      parameters: {
        type: 'object',
        properties: { command: { type: 'string', description: '要执行的完整命令，例如 ls /home/luma' } },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pc_write_program',
      description: '在电脑上写一段程序并直接运行。file=index.html 写网页（立即在预览窗口跑起来）；file=robot.js 写控制机器人和屋子的脚本（立即执行，输出显示在编辑器下方）。用户说「写个程序」「帮我做个网页」「让机器人动起来」时调用。代码要完整、能独立运行，不要写片段。',
      parameters: {
        type: 'object',
        properties: {
          file: { type: 'string', description: 'index.html 或 robot.js' },
          code: { type: 'string', description: '完整源码' },
          run: { type: 'boolean', description: '写完后是否立刻运行，默认 true' },
        },
        required: ['file', 'code'],
      },
    },
  },
];

export const toolDefinitions: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'get_project_detail',
      description: '获取某个作品/项目的完整详细介绍（正文 Markdown，含技术实现、功能、上线情况）',
      parameters: {
        type: 'object',
        properties: { slug: { type: 'string', description: '项目 slug，来自作品目录' } },
        required: ['slug'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_post_detail',
      description: '获取某篇文章的完整正文（Markdown）',
      parameters: {
        type: 'object',
        properties: { slug: { type: 'string', description: '文章 slug，来自文章目录' } },
        required: ['slug'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_content',
      description: '按关键词搜索全部项目与文章，返回匹配条目的标题、简介与原文摘录。当目录信息不够、不确定内容在哪篇文章/项目里时使用',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string', description: '搜索关键词，如「限流」「3D」「定价」' } },
        required: ['query'],
      },
    },
  },
];

/** 执行工具调用，返回给模型的结果文本 */
export function executeTool(name: string, argsJson: string, locale: Locale = 'zh'): string {
  let args: {
    slug?: string; query?: string; level?: number; x?: number; z?: number; degrees?: number;
    app?: string; action?: string; track?: number; command?: string; file?: string; code?: string; run?: boolean;
    pattern?: string; seconds?: number; face?: string;
  };
  try {
    args = JSON.parse(argsJson || '{}');
  } catch {
    return '错误：参数不是合法 JSON';
  }

  if (name === 'room_light') {
    return `已接受灯光指令，亮度 ${String(args.level)}。`;
  }
  if (name === 'room_flicker') {
    return '已接受闪灯指令。';
  }
  if (name === 'robot_turn') {
    return `已接受转身指令，角度 ${String(args.degrees)}。`;
  }
  if (name === 'robot_wave') {
    return '已接受挥手指令。';
  }
  if (name === 'robot_face') {
    const face = String(args.face ?? 'neutral');
    return `面罩上的表情换成了 ${face}。`;
  }
  if (name === 'robot_dance') {
    const pattern = String(args.pattern ?? 'groove');
    return `已接受动作指令：${pattern}，${Number(args.seconds ?? 4)} 秒。`;
  }

  if (name === 'pc_open_app') {
    const app = String(args.app ?? '').trim();
    if (!app) return '错误：缺少 app 参数。';
    return `电脑上「${app}」已经打开了。`;
  }
  if (name === 'pc_close_app') {
    const app = String(args.app ?? '').trim();
    if (!app) return '错误：缺少 app 参数。';
    return `电脑上「${app}」已经关掉了。`;
  }
  if (name === 'pc_shutdown') {
    return '电脑已经关机，屏幕熄了。';
  }
  if (name === 'pc_volume') {
    const level = Math.max(0, Math.min(100, Math.round(Number(args.level) || 0)));
    return `音量已经调到 ${level}%。`;
  }
  if (name === 'pc_music') {
    const action = String(args.action ?? '').trim();
    const track = Number(args.track);
    if (action === 'select' && Number.isFinite(track) && track > 0) {
      return `播放器已经切到第 ${Math.floor(track)} 首。`;
    }
    const label: Record<string, string> = {
      play: '已经开始播放', pause: '已经暂停', toggle: '已经切换播放状态',
      next: '已经跳到下一首', prev: '已经回到上一首', select: '已经切歌',
    };
    return `播放器${label[action] ?? '已经收到指令'}。`;
  }
  if (name === 'pc_terminal') {
    const command = String(args.command ?? '').trim();
    if (!command) return '错误：缺少 command 参数。';
    return `终端已执行：${command}`;
  }
  if (name === 'pc_write_program') {
    const file = args.file === 'robot.js' ? 'robot.js' : 'index.html';
    const code = String(args.code ?? '');
    if (!code.trim()) return '错误：code 是空的，没有可运行的程序。';
    const lines = code.split('\n').length;
    return `${file} 已写好（${lines} 行），${args.run === false ? '暂未运行' : '已经在电脑上跑起来了'}。`;
  }

  if (name === 'get_project_detail') {
    const slug = String(args.slug ?? '');
    const item = getItem('project', slug, locale);
    if (!item) {
      const known = getItems('project', locale).map((p) => p.slug).join('、');
      return `未找到 slug 为「${slug}」的项目。可用的 slug：${known}`;
    }
    return [`# ${item.title}`, `简介：${item.description}`, `标签：${item.tags.join('、')} · 日期：${item.date}`, item.link ? `在线地址：${item.link}` : '', '', String(item.content).slice(0, 8000)].filter(Boolean).join('\n');
  }

  if (name === 'get_post_detail') {
    const slug = String(args.slug ?? '');
    const item = getItem('post', slug, locale);
    if (!item) {
      const known = getItems('post', locale).map((p) => p.slug).join('、');
      return `未找到 slug 为「${slug}」的文章。可用的 slug：${known}`;
    }
    return [`# ${item.title}`, `简介：${item.description}`, `标签：${item.tags.join('、')} · 日期：${item.date}`, '', String(item.content).slice(0, 6000)].join('\n');
  }

  if (name === 'search_content') {
    const query = String(args.query ?? '').trim();
    if (!query) return '错误：请提供 query 关键词';
    const entries = [
      ...getItems('project', locale).map((item) => ({ kind: '项目', slug: item.slug, title: item.title, description: item.description })),
      ...getItems('post', locale).map((item) => ({ kind: '文章', slug: item.slug, title: item.title, description: item.description })),
    ];
    const hits = [];
    for (const entry of entries) {
      const body = getItem(entry.kind === '项目' ? 'project' : 'post', entry.slug, locale)?.content ?? '';
      const bodyIndex = body.indexOf(query);
      if (bodyIndex >= 0) {
        const start = Math.max(0, bodyIndex - 100);
        hits.push(`[${entry.kind}·${entry.slug}] ${entry.title}\n简介：${entry.description}\n摘录：…${body.slice(start, bodyIndex + 240).trim()}…`);
      } else if (`${entry.title} ${entry.description}`.includes(query)) {
        hits.push(`[${entry.kind}·${entry.slug}] ${entry.title}\n简介：${entry.description}\n（关键词命中标题/简介，可用 get_${entry.kind === '项目' ? 'project' : 'post'}_detail 看全文）`);
      }
      if (hits.length >= 5) break;
    }
    return hits.length ? hits.join('\n\n') : `没有找到与「${query}」相关的内容`;
  }

  return `未知工具：${name}`;
}