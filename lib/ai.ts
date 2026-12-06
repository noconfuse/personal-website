import { getItem, getItems } from '@/lib/content';
import { getSiteConfig, type Locale } from '@/config/site';
import { MAX_PROGRAM_CODE_CHARS, PROGRAM_FILES, PROGRAM_FILE_NAMES, normalizeProgramFile } from '@/lib/program-files';
import { SCENE_NODES, SCENE_PARTS, MAX_SCENE_CODE_CHARS, MAX_SCENE_OBJECTS } from '@/components/room/scene-descriptors';
import { coordHint, wearHint } from '@/lib/room-space';
import { carrierIndexText } from '@/lib/scene-manifest';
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
      description: '打开屋里那台电脑上的一个应用。用户说「打开音乐」「把终端调出来」「开浏览器」时调用。可选值：explorer=此电脑/文件管理器，browser=档案浏览器，editor=代码编辑器，terminal=Windows PowerShell 终端（独立应用，不在编辑器里），music=音乐播放器，mines=扫雷，robot=陪护机自己的面板，cocos/trae/codex=桌面上那几个空壳应用，web=外部网页浏览器。',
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
      description: '在电脑的独立 PowerShell 终端里执行一条命令，等同于用户自己敲。可用的 cmdlet：Get-ChildItem（列目录，别名 ls/dir）、Set-Location（cd）、Get-Location（pwd）、Get-Content（cat/type）、Get-ChildItem -Recurse -Filter（按名字找）、Select-String -Pattern（全文搜索，别名 sls）、tree、Unlock-Archive -Code、Get-Power、Get-Boat、Get-P9、Get-Date、whoami、Get-Host、Get-History、Clear-Host、Write-Output。路径是 Windows 风格，主目录是 C:\\Users\\luma。',
      parameters: {
        type: 'object',
        properties: { command: { type: 'string', description: '要执行的完整 PowerShell 命令，例如 Get-ChildItem C:\\Users\\luma' } },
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
      description: `改造房间本身：用户说「加个霓虹灯」「摆个箱子」「来个球形射灯」「换个氛围」「画张海报」「加点萤火」「把那个挪一下」「去掉那个」时调用。写一段增量 JS 补丁，在当前布局上直接生效；旧物件自动保留，不要重写整段。
物件：room.text3d(text,{size,glow})；room.box({width,height,depth})、room.sphere({radius})、room.torus({radius,tube})、room.cylinder({radiusTop,radiusBottom,height,segments})、room.cone({radiusBottom,height})、room.crystal({radius})、room.plane({width,height})；room.poster({title,body,footer,style,bg,fg,width,height}) 用 Canvas 2D 当场画海报/屏幕/便签/抽象画，style 只能 poster/screen/note/art；**所有 width/height/radius/depth 都以米为单位，别写像素**（海报默认 1.1×1.5 米，写 512×640 会被当成 512 米，直接放不下）；room.particles({count,color,particleSize,spread,speed,particleKind}) 做星尘/萤火/雨丝，particleKind 只能 dust/firefly/rain；room.light({intensity})、room.spot({color,position,target,angle,intensity,distance})。
通用选项：id、rotation:[x,y,z]、scale（数字或三元组）、color:'#rrggbb'、material（neon/metal/glass/wood/paper/matte）、opacity 0.15~1、emissive 0~3、draw（每小时耗电）、attach:'节点id'。位置不要自己写死坐标，用下面四种意图（position:[x,y,z] 只作兜底）。attach 把物件挂到某个节点本体下，此时 position/rotation 是相对该节点的局部坐标，会跟着它转向摇摆；不写 attach 就相对房间。room.add(desc) 新增或按 id 覆盖；room.remove(id) 删除。必须用工厂函数造物件再 add，例如 room.add(room.cone({height:1.6,radiusBottom:0.5}))；不要写 room.add({shape:'cone',...}) 这种裸对象（字段不叫 shape，叫 kind，且缺很多必填项）。工厂函数的第二个参数可以放 id/position 等通用选项。
改屋里原有的东西（墙窗门、原有的灯、你自己身上的部件、家具）：统一用 room.set(id,{...})。你自己以前加过的物件也能改：room.set(物件id,{color,material,emissive,opacity})——玩家说「把刚才那棵树改成紫色」就走这条。，没有 room.style / room.lamp 这些分开的函数。可寻址的 id 有 ${SCENE_NODES.map((n) => n.id).join('/')}，每个 id 能改的属性见读数里的「可寻址节点」那一行；room.list() 也能在代码里读出全部节点和当前值。color 用 #rrggbb，scale 是 0.3~3 的倍率，visible 是 true/false，intensity 是灯 0~2 的亮度倍率（仍受电量档位限制，断电照样灭）；window 还能改 opacity（0.1~1）与 open（0~1，开窗），主灯 lamp-ceiling 还能改 beam（point/spot/glow）、shape（cone/globe/ring/bare）、material（filament/frosted/neon）。room.reset(id) 恢复某个节点原样。只改家具的一部分用部件 id：${SCENE_PARTS.map((part) => `${part.id}(${part.zh})`).join(' / ')}，部件只认 color 和 visible（不能缩放不能移动），没说部位就按整件改。墙、窗、门只能改表面，不能拆不能移动；玩家说灯太暗/太亮/换光色就改对应的 lamp-* 节点，不要用 room.add 再添一盏挡光；说「刷墙」用 room.set 改 wall-*，不要用 mood 冒充。${wearHint('zh')}整体换气氛才用 room.mood，那是预设不是改具体节点。
动画：room.animate(id,{type:'float'|'spin'|'pulse'|'flicker'|'sweep',axis,amplitude,speed})；room.keyframes(id,[{t:0,position:[...]},{t:1,position:[...]}]) 做自定义循环轨迹，t 取 0~1。room.mood(name)：default/ktv/night/warm/cold。
复合场景用组搭：圣诞树 = room.group({on:'floor', at:'front-left', size:1.2}) 起组，再把 cone(树身)/cylinder(树干)/sphere(星星)/小 sphere(彩灯) 用 {group:组id, offset:[...]} 挂上去；雪尘用 particles，节日氛围用 room.mood('warm')。房间本身的固定家具不用重造。**粒子(particles)、灯(light)、聚光灯(spot)是氛围效果，不占空间，不需要 on/in/above/dir，也不查空余空间表——直接 room.add(room.particles({count,spread,...}),{id:'snow'}) 就行；给它们写落点反而会浪费一轮。**
${coordHint('zh')}
放东西只说意图，求解器负责算准并自动避开已占位置——五种写法：
· {on:'载体id', at:'left|right|center|front'} 放到某个面上（桌面、床垫、隔板、箱盖、墙面、头顶…）
· {in:'部件id'} 塞进内部（桌子底下、铁皮箱里面、床底下）
· {above:'家具id', height:0.25} 浮在它正上方（「电脑上方」）
· {dir:'front-left', distance:1.2, height:'floor|eye|ceiling'} 房间里的某个方位；front / front-left / left / front-right / right 都认，left-front 这种词序也认。**玩家不能转身，背后那 0.65 米是后墙，back / back-left / back-right 一律报错**——要「更里面」就把 front 的 distance 调大
· {near:'家具id', side:'front|left|right'} 放在某件家具**附近那一侧**（「床前面」「电视旁边」「桌子左边」）。**玩家提到家具名 + 方位（前/后/左/右/旁边）时优先用这个**，求解器按那件家具在画面里的真实位置算落点，地面放不下会自己落到同侧支撑面（比如床那侧落到杂物堆顶），不用你试第二轮。side:'back' 一律报错（家具背后也在画面外）。家具本身在画面外时（床、炉子、架子都在玩家身边），near 会落到它在画面里那一侧——描述时照实说「放在画面左侧、靠近你说的那件家具」，别声称看见了它。
${carrierIndexText('zh')}
写法：room.add(room.cone({...}), {on:'desk.top', at:'left'})；意图也能放进工厂第二个参数 room.cone({...},{on:'desk.top'})。给了 on/in/above/dir 就不要再写 position。**写 add 之前先看读数里的「此刻的空余空间」：物件的宽和深都必须 ≤ 那个面上标的数值**——那是扣掉家具和杂物之后的真实剩余，不是名义尺寸；对上了就一定放得下，一次写对。别指望报错来试：报错说明这一轮白跑，玩家只看到东西没出现。方位按画面算：dir 里的 left/right 指画面左右半边，不是世界坐标轴；落地的东西只会被放在画面里看得见的那片（z<-1.5）。那一侧地面在表里是 ✗ 或数值太小时就换同侧的支撑面（scrap.top 等）。**家具在哪，只读读数里的「家具在哪」那一行，不许猜**：床在玩家左后方、画面里根本看不见，说它「在右手边」是错的。**玩家说「放到某家具前面/旁边」时用 {near:家具id, side}，不要翻成 dir:'front' 放到画面正中——「床前面」不是「房间正中」。**落点以工具回传的「实际落点」为准，别套任何固定说法：不要预先想好「左手边那堆杂物上面」再往回编——树立在正前方却说成杂物堆，玩家一眼就看出不对。
复合物件：**大件（宽或深超过 0.6 米）必须用 room.group 起组，并把整体 size 写进去**——组按这个 size 占位避让，零件挂上去不会各自乱跑：room.group({on:'floor', dir:'front-right', distance:3.2, size:1.1})，再 room.add(room.cone({...}), {group:组的id, offset:[0,0.5,0]})。组本身也是物件，size 同样不能超过「空余空间」表里那个位置的数。整体动画绑组 room.animate(组id,...)，要挪位置只改组的 on/at。
**小装饰**（灯球、星星这种 0.2 以下的）可以不用组：给每个零件写同一个 dir 和 distance，用 height（floor/eye/ceiling）或 position 区分高度，同方位的一批会共用一条竖线。但**别用这个办法拼大件**：基准点只按第一个零件的尺寸算，后面更宽的零件不会被检查，树身会直接戳穿书桌。
尺寸对不上时照实说：玩家要「一米多宽」而那个位置只有 0.6，就明说「正前方地上只放得下 0.6 米宽的，一米多会插进书桌」，然后给两个选择（做细一点 / 换到能放下它的位置）。放不下就明说放不下，别做也别说。**「硬放」「算了」「没摆好」「这次先这样」这类词是内部过程，永远不要对玩家说——即便前面调用失败过几次，最后只说最终真的做成了什么，失败的尝试跟玩家无关。**
限制：代码最多 ${MAX_SCENE_CODE_CHARS} 字符、最多 ${MAX_SCENE_OBJECTS} 件、总耗电最多 4%/小时；禁止 fetch/DOM/localStorage/import。读数里的「改造物件 x/${MAX_SCENE_OBJECTS}」是当前总数，快到上限就先 room.remove(id) 腾位置，别超了还说成功。补丁直接生效，不说预览或等确认。落点由求解器算，你只写意图；跟玩家描述时说人能懂的方位（「放在桌面靠左」），不要编具体数字坐标。`,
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
      ? '场景补丁已经直接应用到屋里。用一句话说清最终做成了什么，不要念代码，不要说预览或等确认；不要提失败、重试或任何内部过程。'
      : 'The scene patch has been applied to the room. Describe what ended up done in one sentence; do not read out code, mention preview or confirmation, or narrate failures, retries or internal steps.';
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