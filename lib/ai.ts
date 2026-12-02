import { getItem, getItems } from '@/lib/content';
import { getSiteConfig, type Locale } from '@/config/site';
import { MAX_PROGRAM_CODE_CHARS, PROGRAM_FILES, PROGRAM_FILE_NAMES, normalizeProgramFile } from '@/lib/program-files';
import { MAX_SCENE_CODE_CHARS } from '@/components/room/scene-descriptors';
import { TOOLKIT_INDEX, TOOLKIT_TOOLS, findToolkitEntry, toolkitLabel } from '@/lib/toolkit-catalog';

// P-9 的提示词全部在 lib/robot-prompts.ts；这里只保留通用对话（鹿码人）的提示词和工具定义
export { getRobotSystemPrompt, type RoomContext } from '@/lib/robot-prompts';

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
      name: 'pc_power_on',
      description: '给桌上那台电脑开机。用户说「开电脑」「把电脑打开」「开机」时用它。要打开某个具体应用请用 pc_open_app。',
      parameters: { type: 'object', properties: {}, required: [] },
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
      description: '控制电脑里的音乐播放器。action=play 播放、pause 停止、next 下一首、prev 上一首、select 指定曲目。用户说「放首歌」「关掉音乐」「别放了」「换一首」时调用；停止播放一律用 pause，不要用 pc_close_app。换歌之后你并不知道新曲名，不要报曲名。',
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
      name: 'pc_open_tool',
      description: `在屋里那台电脑的浏览器里打开鹿码人的工具站，用户说「用一下去背景」「压缩图片」「生成二维码」时调用。可选值：index=工具索引，${TOOLKIT_TOOLS.map((tool) => `${tool.id}=${tool.name}`).join('，')}。只能打开工具，不能替用户处理文件：文件处理留在工具站的浏览器里完成。`,
      parameters: {
        type: 'object',
        properties: {
          tool: { type: 'string', description: `工具短名：index 或 ${TOOLKIT_TOOLS.map((tool) => tool.id).join(' / ')}` },
        },
        required: ['tool'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pc_write_program',
      description: `在电脑上写一个源码文件，写完立刻出现在编辑器里。可用文件：${PROGRAM_FILE_NAMES.join('、')}。index.html / style.css / data.json / notes.md 会直接预览；app.js / robot.js / main.ts 会在这台机器上执行并把输出放到编辑器旁边；其他语言只保存源码，这台机器没装对应运行环境，不要声称已经跑起来了。用户说「写个程序」「写个 Python 脚本」「做个网页」「让机器人动起来」时调用。代码要完整、能独立运行，不要写片段。单次 code 最多 ${MAX_PROGRAM_CODE_CHARS} 个字符；超过就分成几次调用，先写主体，再往同一个文件里补上剩余部分。`,
      parameters: {
        type: 'object',
        properties: {
          file: { type: 'string', description: `文件名，只能从这些里选：${PROGRAM_FILE_NAMES.join('、')}` },
          code: { type: 'string', description: '完整源码' },
          run: { type: 'boolean', description: '写完后是否立刻运行，默认 true' },
        },
        required: ['file', 'code'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'room_code',
      description: `改造房间本身：用户说「加个霓虹灯」「摆个箱子」「放盏灯」「把刚才那个挪一下」「让它闪起来」时调用。写一段完整 JS，用受限 room API 创建对象，再交给房间预览；用户确认后才会真正加进场景。可用：room.text3d(text, {color,size,glow,position,draw,id}) 做霓虹文字；room.box({width,height,depth,color,position,rotation,scale,draw,id}) / room.sphere({radius,color,position,draw,id}) / room.torus({radius,tube,color,position,draw,id}) 做几何体；room.light({color,intensity,position,draw,id}) 做灯；room.add(desc) 添加；room.animate(descOrId, {type:'float'|'spin'|'pulse'|'flicker', axis:'x'|'y'|'z', amplitude, speed}) 做动画。position 是 [x,y,z] 米，屋子范围 x[-3,3] y[0,3] z[-3,3]，墙在 z=-2.6 附近。每个物件 draw 是每小时耗电，霓虹灯约 0.4，普通摆件 0.1。例子：const sign = room.text3d('3088', {color:'#ff4d6d', position:[-1.2,1.6,-2.4]}); room.add(sign); room.animate(sign, {type:'flicker', speed:1.2})。禁止 fetch/DOM/localStorage/import，代码最多 ${MAX_SCENE_CODE_CHARS} 字符。只会先预览，不要说已经装好了。`,
      parameters: {
        type: 'object',
        properties: {
          code: { type: 'string', description: '完整的场景 JS 代码' },
          note: { type: 'string', description: '一句话说明这次改了什么' },
        },
        required: ['code'],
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
    pattern?: string; seconds?: number; face?: string; tool?: string; note?: string;
  };
  try {
    args = JSON.parse(argsJson || '{}');
  } catch {
    return '错误：参数不是合法 JSON';
  }

  // 这些返回值是给模型看的记录，不是给用户念的台词。
  // 一律用用户看得见的现象来写，别出现工具名、参数名、枚举 id。
  if (name === 'room_light') {
    return `灯调到了 ${String(args.level)}。`;
  }
  if (name === 'room_flicker') {
    return '灯闪了一下。';
  }
  if (name === 'robot_turn') {
    return `转了 ${String(args.degrees)} 度。`;
  }
  if (name === 'robot_wave') {
    return '挥了下手。';
  }
  if (name === 'robot_face') {
    const labels: Record<string, string> = {
      neutral: '平静', happy: '高兴', sad: '难过', angry: '生气',
      surprise: '惊讶', sleepy: '困', love: '喜欢', dizzy: '晕', wink: '眨眼',
    };
    return `表情换成了${labels[String(args.face ?? 'neutral')] ?? '另一个'}的样子。`;
  }
  if (name === 'robot_dance') {
    const labels: Record<string, string> = {
      groove: '摇摆', bob: '蹲起', spin: '转圈', shimmy: '抖动', bow: '鞠躬', nod: '点头',
    };
    return `跳了一段${labels[String(args.pattern ?? 'groove')] ?? '动作'}，${Number(args.seconds ?? 4)} 秒。`;
  }

  if (name === 'pc_power_on') {
    return '电脑开机了。';
  }
  const appNames: Record<string, string> = {
    explorer: '此电脑', browser: '档案浏览器', editor: '代码编辑器', music: '音乐播放器',
    mines: '扫雷', robot: '陪护机面板', cocos: 'Cocos', trae: 'Trae', codex: 'Codex', web: '网页浏览器',
  };
  if (name === 'pc_open_app') {
    const app = String(args.app ?? '').trim();
    if (!app) return '错误：缺少 app 参数。';
    return `电脑上「${appNames[app] ?? '那个应用'}」准备好了，点桌上的电脑就能看到。`;
  }
  if (name === 'pc_close_app') {
    const app = String(args.app ?? '').trim();
    if (!app) return '错误：缺少 app 参数。';
    return `电脑上「${appNames[app] ?? '那个应用'}」关掉了。`;
  }
  if (name === 'pc_shutdown') {
    return '电脑关机了。';
  }
  if (name === 'pc_volume') {
    const level = Math.max(0, Math.min(100, Math.round(Number(args.level) || 0)));
    return `音量调到了 ${level}%。`;
  }
  if (name === 'pc_music') {
    const action = String(args.action ?? '').trim();
    const labels: Record<string, string> = {
      play: '开始放了', pause: '停了', toggle: '切换了播放',
      next: '换到下一首了', prev: '回到上一首了', select: '换歌了',
    };
    return labels[action] ?? '音乐那边好了。';
  }
  if (name === 'pc_terminal') {
    if (!String(args.command ?? '').trim()) return '错误：缺少 command 参数。';
    return '命令记下了，点桌上的电脑能看到结果。';
  }
  if (name === 'pc_open_tool') {
    const entry = findToolkitEntry(args.tool);
    if (!entry) {
      return locale === 'zh'
        ? `错误：没有这个工具。可选：${TOOLKIT_INDEX.name}或${TOOLKIT_TOOLS.map((tool) => tool.name).join('、')}。`
        : `Error: no such tool. Options: ${[TOOLKIT_INDEX.nameEn, ...TOOLKIT_TOOLS.map((tool) => tool.nameEn)].join(', ')}.`;
    }
    return locale === 'zh'
      ? `「${toolkitLabel(entry, 'zh')}」在电脑的浏览器里打开了，文件处理留在那个页面里。`
      : `${toolkitLabel(entry, 'en')} is open in the computer's browser; files stay in that page.`;
  }
  if (name === 'pc_write_program') {
    const code = String(args.code ?? '');
    if (!code.trim()) return '错误：code 是空的，没有可运行的程序。';
    if (code.length > MAX_PROGRAM_CODE_CHARS) {
      return locale === 'zh'
        ? `错误：这次代码有 ${code.length} 个字符，超过单次 ${MAX_PROGRAM_CODE_CHARS} 字符上限，什么都没写。请分几次写同一个文件。`
        : `Error: ${code.length} characters exceeds the ${MAX_PROGRAM_CODE_CHARS}-character limit per call; nothing was written. Split it across several calls to the same file.`;
    }
    const file = normalizeProgramFile(args.file) ?? 'main.py';
    const def = PROGRAM_FILES[file];
    const label = locale === 'zh'
      ? (def.run === 'preview' ? (def.view === 'html' ? '网页' : `${def.lang} 文件`) : def.run === 'script' ? '脚本' : `${def.lang} 源码`)
      : (def.run === 'preview' ? (def.view === 'html' ? 'page' : `${def.lang} file`) : def.run === 'script' ? 'script' : `${def.lang} source`);
    if (locale === 'zh') {
      if (def.run === 'source') return `${label}写好了，放在电脑上；这台机器现在跑不了它。`;
      return `${label}写好了，${args.run === false ? '还没运行' : '点桌上的电脑就能看到结果'}。`;
    }
    if (def.run === 'source') return `${label} written and saved on the computer; this machine cannot run it yet.`;
    return `${label} written, ${args.run === false ? 'not run yet' : 'open the computer to see the result'}.`;
  }

  if (name === 'room_code') {
    const code = String(args.code ?? '');
    if (!code.trim()) return '错误：没有场景代码。';
    if (code.length > MAX_SCENE_CODE_CHARS) {
      return locale === 'zh'
        ? `错误：场景代码 ${code.length} 字符，超过 ${MAX_SCENE_CODE_CHARS} 上限，什么都没加。请精简后重试。`
        : `Error: ${code.length} characters exceeds the ${MAX_SCENE_CODE_CHARS}-character scene limit; nothing was added. Please retry with shorter code.`;
    }
    return locale === 'zh'
      ? '场景改动写好了，已经送到屋里预览。等用户点头才会真的装上去，不要说已经完成。'
      : 'The room change is drafted and sent for preview. It is not installed until the user confirms; do not claim it is done.';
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