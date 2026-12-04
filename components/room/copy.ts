import type { Locale } from '@/config/site';

/** 房间里可交互的物件 */
export type HotspotId =
  | 'computer'
  | 'robot'
  | 'robotSwitch'
  | 'radio'
  | 'tv'
  | 'newspaper'
  | 'farm'
  | 'poster'
  | 'notice'
  | 'calendar'
  | 'toilet'
  | 'door'
  | 'shelf'
  | 'diary'
  | 'box'
  | 'stove'
  | 'window'
  | 'ladder'
  | 'breaker'
  | 'floodMark'
  | 'cache'
  | 'sill'
  | 'photo';

export type FarmTask = { done: boolean; text: string };
export type DiaryEntry = { date: string; text: string };

export type RoomCopy = {
  hud: {
    sector: string; hint: string; found: string; sound: string; muted: string;
    power: string; lowPower: string; criticalPower: string; breakerOff: string;
    /** 身上带着的东西：拿在手里却没地方用的，就靠这一排提醒 */
    pocket: string;
    items: { key: string; fuse: string; seed: string };
    uses: { key: string; fuse: string; seed: string };
    robotOn: string; robotOff: string;
    robotConfirm: string; confirm: string; cancel: string;
  };
  hover: string;
  labels: Record<HotspotId, string> & { computerOff: string; computerAlreadyOn: string; computerDead: string; robotDead: string; noBluetooth: string; musicEmpty: string; volume: string; computerAlreadyOff: string };
  /** 设备跑不动 WebGL 时退成的纯文字页 */
  fallback: { title: string; body: string };
  panels: {
    computer: {
      heading: string; worksTitle: string; unit: string; adTitle: string; adBody: string; adCta: string;
      tabs: { archive: string; about: string; log: string; code: string };
      back: string; visit: string; code: string; empty: string;
      codeTitle: string; codeHint: string; run: string; clear: string; codeIntro: string; output: string;
      logTitle: string; logIntro: string; logEmpty: string;
      resources: { power: string; water: string; food: string; boat: string; shared: string };
      choiceTitle: string; choiceHint: string;
      choices: { keep: string; chargeRoom: string; chargeRobot: string };
    };
    robot: { heading: string; model: string; maker: string; body: string; deadBody: string; talk: string; wake: string; noPower: string; offline: string; statusOff: string };
    notice: { heading: string; masthead: string; body: string[]; note: string };
    calendar: { heading: string; note: string };
    toilet: { heading: string; body: string; note: string };
    radio: { heading: string; body: string; signal: string[]; stations: { freq: string; label: string }[]; noPower: string };
    tv: { heading: string; body: string; log: string };
    newspaper: { heading: string; masthead: string; date: string; headline: string; body: string[] };
    poster: { heading: string; body: string };
    photo: { heading: string; body: string };
    farm: { heading: string; note: string; tasks: FarmTask[] };
    door: { heading: string; body: string };
    shelf: { heading: string; body: string; listTitle: string; techTitle: string; back: string; empty: string; tucked: string };
    diary: { heading: string; byline: string; entries: DiaryEntry[]; lastPage: string };
    box: {
      heading: string;
      body: string;
      tag: string;
      prompt: string;
      hint: string;
      wrong: string;
      cleared: string;
      locked: string;
      open: string;
    };
    stove: { heading: string; body: string; log: string };
    window: { heading: string; body: string; sighting: string; darkSighting: string; marks: string };
    ladder: { heading: string; body: string; note: string };
    breaker: { heading: string; body: string; note: string; mainLabel: string; mainOn: string; mainOff: string; signal: string; signalProgress: string; qrAlt: string; beacon: string; beaconCopied: string };
    scene: { open: string; undo: string; redo: string; original: string; pickHint: string; reverted: string; source: string; empty: string; applied: string; error: string; hint: string };
    floodMark: { heading: string; body: string; note: string };
    cache: { heading: string; sealed: string; noKey: string; action: string; opened: string; taken: string; emptied: string };
    sill: { heading: string; empty: string; noSeed: string; action: string; growing: string[] };
  };
};

export const ROOM_COPY: Record<Locale, RoomCopy> = {
  zh: {
    hud: {
      sector: '3088 · 第七区 · 室内',
      hint: '按住拖动，360° 环顾 · 点击物件查看',
      found: '已查看',
      sound: '声音',
      muted: '静音',
      power: '电量',
      lowPower: '电量偏低',
      criticalPower: '电量耗尽',
      breakerOff: '总闸跳了',
      pocket: '身上',
      items: { key: '钥匙', fuse: '保险丝', seed: '种子' },
      uses: { key: '门板上那道缝', fuse: '配电箱', seed: '窗台的铁罐' },
      robotOn: '陪护机 · 开',
      robotOff: '陪护机 · 关',
      robotConfirm: '开启陪护机？',
      confirm: '确认开启',
      cancel: '取消',
    },
    hover: '点击查看',
    fallback: {
      title: '屋里太暗，画面没能亮起来',
      body: '这台设备跑不动光线。下面的东西还读得出来。',
    },
    labels: {
      computer: '还在运行的电脑',
      computerOff: '关着的电脑',
      computerAlreadyOn: '电脑本来就开着。',
      computerDead: '没电的电脑',
      noBluetooth: '蓝牙断了，P-9 够不到那台电脑。',
      musicEmpty: '那台机器里没有可放的音频。',
      volume: '音量',
      computerAlreadyOff: '电脑本来就没开着。',
      robot: '埋在废铁里的陪护机',
      robotDead: '停了的陪护机',
      robotSwitch: '陪护机开关',
      radio: '旧收音机',
      tv: '关着的电视',
      newspaper: '受潮的报纸',
      farm: '自给种植计划',
      poster: '墙上的海报',
      notice: '墙上的告示',
      calendar: '墙上的日历',
      toilet: '角落里的马桶',
      door: '封死的门',
      shelf: '墙角的铁架',
      diary: '一本日记',
      box: '桌下的铁皮箱',
      stove: '还在烧的铁炉',
      window: '贴着胶带的窗',
      ladder: '靠墙的梯子',
      breaker: '马桶旁的配电箱',
      floodMark: '门左侧框上的旧水痕',
      cache: '门板上那道缝',
      sill: '窗台上的铁罐',
      photo: '桌上的合照',
    },
    panels: {
      computer: {
        heading: '还在运行的电脑',
        worksTitle: '残存作品档案',
        unit: '件',
        adTitle: '仍在接单',
        adBody: '如果你还活着，又刚好需要有人把东西做出来——写代码、做产品、把想法落到地上。我还在做。',
        adCta: '发一封邮件',
        tabs: { archive: '档案', about: '关于', log: '日志', code: '终端' },
        back: '回到档案',
        visit: '打开线上版本',
        code: '看源码',
        empty: '档案已经读不出来了。',
        codeTitle: 'ROBOT CONTROL · JS',
        codeIntro: '写几行代码，直接让屋里那台陪护机动起来。改完按运行。',
        codeHint: '可用：robot.say(话) · robot.face(表情) · robot.turn(度) · robot.wave() · robot.dance(动作, 秒) · robot.setCore(颜色) · robot.reset() · room.light(倍率) · room.flicker() · log(内容)',
        run: '运行',
        clear: '清空输出',
        output: '输出',
        logTitle: '屋内日志',
        logIntro: '日历每天撕一页。船来过，水少下去，有人把一份补给留给了别人。',
        logEmpty: '还没有记录。明天再来看。',
        resources: {
          power: '电量',
          water: '淡水',
          food: '口粮',
          boat: '船来访',
          shared: '扫码充电',
        },
        choiceTitle: '船留下的额外补给',
        choiceHint: '一份补给，只能选一个去处。',
        choices: {
          keep: '留给自己',
          chargeRoom: '给房屋充电',
          chargeRobot: '给 P-9 充电',
        },
      },
      robot: {
        heading: '半报废的陪护机',
        model: '陪护型 P-9',
        maker: '合众智造 · 出厂编号 3088-P9-0417',
        body: '它下半身埋在废铜烂铁里，右臂断了。胸腔那盏小灯还亮着，一亮一亮，像还认得人。它说它还能回答问题。',
        deadBody: '它下半身埋在废铜烂铁里，右臂断了。胸腔那盏小灯不亮了。',
        talk: '和它说说话',
        wake: '系统开启。我在。',
        noPower: '电量太低。P-9 没有醒来。',
        offline: 'P-9 没有开机。',
        statusOff: '已关闭',
      },
      notice: {
        heading: '请勿饮用海水',
        masthead: '告示 · 第七区配给署',
        body: [
          '海水中盐分过高，饮后三日即病。',
          '每人每日配给淡水 1.5 升，凭牌领取，不得代领。',
          '雨水请先煮沸，再分给儿童。',
        ],
        note: '纸角泡烂了，红章还压得很清楚。',
      },
      calendar: {
        heading: '墙上的日历',
        note: '每天撕一页。撕到哪一页，外面的水才会退，没人知道。',
      },
      toilet: {
        heading: '角落里的马桶',
        body: '水箱是空的，按钮锈得按不下去。坐圈倒还干净——这屋里唯一比床干净的地方。',
        note: '第七区的规矩：能冲的水，比能喝的水还贵。',
      },
      radio: {
        heading: '收音机',
        body: '旋钮早就锈住了。你使了点劲，还是把它拧开了。屋里所有的声音，一下子都被它压住了。',
        signal: ['「……沙沙……」', '「……还在……还在……还在……」', '「……别喝海水……」'],
        stations: [
          { freq: '87.3', label: '沙沙，偶尔一句「别喝海水」' },
          { freq: '104.7', label: '很轻，机器贴着耳朵重复「还在」' },
          { freq: '121.5', label: '只有沙沙' },
        ],
        noPower: '没电。总闸在马桶旁的配电箱里。',
      },
      tv: {
        heading: '关着的电视',
        body: '你按下开关。屏幕亮了一瞬，全是雪，像有人在里面下了一整夜的雨，然后又灭了。',
        log: '最后一次信号：3071 年 3 月 9 日。屏幕上循环着一行字：往高处走，别喝海水，等亮灯的窗。',
      },
      newspaper: {
        heading: '受潮的报纸',
        masthead: '潮线日报',
        date: '3088 年 4 月 11 日 · 第 2 版',
        headline: '海平面再涨 0.7 米，第七区开始北撤',
        body: ['补给船这个月只到了一次。', '「各家把水桶搬到屋顶，雨随时会来。」', '第四栏：耐盐作物试种名单，共 41 户。'],
      },
      poster: {
        heading: '墙上的海报',
        body: '旧世界的广告，下半张被海水泡烂了。你还看得清一行字：「畅饮无限 · 纯净水年卡」。旁边有人用红笔补了一句：别信。',
      },
      photo: {
        heading: '桌上的合照',
        body: '三个人，一面空墙。相框靠在桌角，边角磨白了，颜色褪得很轻。',
      },
      farm: {
        heading: '自给种植计划',
        note: '背面写着：等下一场雨。',
        tasks: [
          { done: true, text: '清点种子库 · 还剩 41 种能发芽' },
          { done: true, text: '搭好第三层水培架（阳台）' },
          { done: false, text: '接雨水管到储水桶 · 等下一场雨' },
          { done: false, text: '试种耐盐小白菜 · 观察 14 天' },
          { done: false, text: '用废电池做一盏补光灯' },
          { done: false, text: '记下每个人每天的口粮' },
        ],
      },
      door: {
        heading: '封死的门',
        body: '门外是水。三根钢梁，用了一整年才把门封上。最上面那根钢梁底下，靠门轴那一侧，门板像是能揭开——缝里的漆掉得比别处干净。',
      },
      shelf: {
        heading: '墙角的铁架',
        body: '上层还剩一点物资：盐、电池、几罐看不清标签的东西。下层压着一沓写过的纸，被水汽泡软了，字还认得出。',
        listTitle: '压在下面的手稿',
        techTitle: '夹在中间的技术笔记',
        back: '把手稿放回去',
        empty: '纸都黏成一坨了，揭不开。',
        tucked: '铁架最里面，还压着一小包白糖，封着口，上面写着「等生日」。',
      },
      diary: {
        heading: '一本日记',
        byline: '字迹越写越大，像是后来手不太稳了。',
        entries: [
          { date: '03.02', text: '今天把第三层水培架搭好了。种子是去年那批，但愿能发芽。' },
          { date: '03.19', text: '楼上又搬走两户。走之前留了一桶水，没要东西。' },
          { date: '04.11', text: '补给船迟了六天。报纸说海又涨了。我把水桶搬到了屋顶。' },
          { date: '04.30', text: '陪护机的下半身陷在废铁里，剩个上半身还能说话。胸腔那盏灯还亮着，像是在等我。' },
          { date: '05.08', text: '该记的都记在这本里了。如果哪天我记不动了，翻到最后一页。' },
        ],
        lastPage: '最后一页只写了一行：编号最后四位。记得住，就不会忘。',
      },
      box: {
        heading: '桌下的铁皮箱',
        body: '一只旧铁皮箱，四位数字的锁，锈得还算灵活。箱盖上贴着标签：「第七区配给 · 私人物品」。',
        tag: '第七区配给 · 私人物品',
        prompt: '四位密码',
        hint: '日记说：编号最后四位。',
        wrong: '锁扣弹了回去，箱子里传出一声闷响。',
        cleared: '清空',
        locked: '锁着',
        open: '打开',
      },
      stove: {
        heading: '还在烧的铁炉',
        body: '炉子里塞的是拆下来的家具。橙色的光从缝里漏出来，是这个屋子里唯一还在自己发热的东西。',
        log: '炉边用炭写着一行：一天两块。烧完这月的，就只剩墙了。',
      },
      window: {
        heading: '贴着胶带的窗',
        body: '玻璃上蒙着一层盐，一层又一层。你用手擦出一小块，往外看。',
        sighting: '海面平得没有边。远处一艘补给船的黑影，慢慢地，从左边挪到右边，走了很久才挪完。',
        darkSighting: '海上什么都没有。灯灭了，他们看不见这里。',
        marks: '窗台内侧刻着一道一道的横线，一共 47 道。最深的几道，边缘已经发白。',
      },
      ladder: {
        heading: '靠墙的梯子',
        body: '梯子通到天台。爬上去，风里全是盐味。天台上没有路，没有别的楼，只有无边的海，一直在涨。',
        note: '最上面一级横档磨得发亮。旁边垂着一截断掉的线头。',
      },
      breaker: {
        heading: '马桶旁的配电箱',
        body: '一排旧闸刀，一块几乎不亮的小灯。盒底那根线穿进墙里，另一头不在屋里。',
        note: '小灯旁刻着：SHARE / 3088。',
        mainLabel: '总闸',
        mainOn: '合着',
        mainOff: '跳了 · 推上去',
        signal: '扫码回电',
        signalProgress: '{used}/{total}',
        qrAlt: '公众号二维码',
        beacon: '复制坐标',
        beaconCopied: '已复制',
      },
      scene: {
        open: '看看屋子里的改造',
        undo: '退回上一版',
        redo: '回到最新一版',
        original: '回到原始版',
        pickHint: '点这一版就能切过去',
        reverted: '现在是原始版，屋子空着。想看改造就点上面任意一版。',
        source: '这一版的代码',
        empty: '屋里还没有加装任何东西。',
        applied: '改好了。不满意就在改造列表里点另一版。',
        error: '这段代码没能跑起来：',
        hint: '改造会直接生效；点列表里的任意一版就能切过去，也可以回到原始版。',
      },
      floodMark: {
        heading: '门左侧框上的旧水痕',
        body: '门的左边框上有一排细刻线，旁边是被水泡白的年份。最低的一道是 2056，最高的一道是 3088。',
        note: '有人每次水退了就刻一道。后来大概没再退过。',
      },
      cache: {
        heading: '最上面那根钢梁下面',
        sealed: '门板上有一道缝，缝里是个锁孔。漆掉了，露出来的铁是新的。',
        noKey: '锁孔是空的。钥匙压在箱子最上面。',
        action: '用钥匙撬开',
        opened: '盖板掀开，里面垫着油布：一瓶淡水、一包种子。他一样都没舍得用。',
        taken: '种子进了你的外套口袋。水还留在缝里。',
        emptied: '盖板开着，油布还在，角上洇开一小片水渍。',
      },
      sill: {
        heading: '窗台上的铁罐',
        empty: '一只旧铁罐，里面是去年干掉的土，硬得能敲出声。',
        noSeed: '土还是干的。要有种子才行。',
        action: '把种子按进土里',
        growing: [
          '土面鼓起一小块。你今天做了一件很久没人做过的事。',
          '顶出来一截芽，白得发亮，弯着。',
          '两片小叶子撑开了，朝着窗缝那点光。它不管外面是什么。',
        ],
      },
    },
  },
  en: {
    hud: {
      sector: '3088 · SECTOR 07 · INDOOR',
      hint: 'Drag to look around 360° · Click an object',
      found: 'SEEN',
      sound: 'SOUND',
      muted: 'MUTED',
      power: 'PWR',
      lowPower: 'LOW POWER',
      criticalPower: 'NO POWER',
      breakerOff: 'BREAKER TRIPPED',
      pocket: 'CARRIED',
      items: { key: 'KEY', fuse: 'FUSE', seed: 'SEEDS' },
      uses: { key: 'the seam in the door', fuse: 'the breaker panel', seed: 'the can on the sill' },
      robotOn: 'CARETAKER · ON',
      robotOff: 'CARETAKER · OFF',
      robotConfirm: 'Wake the caretaker?',
      confirm: 'Turn on',
      cancel: 'Cancel',
    },
    hover: 'CLICK TO INSPECT',
    fallback: {
      title: 'The room is too dark to light up',
      body: 'This device cannot run the light. What is below can still be read.',
    },
    labels: {
      computer: 'A computer still running',
      computerOff: 'A computer, switched off',
      computerAlreadyOn: 'The computer was already on.',
      computerDead: 'A computer with no power',
      noBluetooth: 'Bluetooth is down — P-9 cannot reach that computer.',
      musicEmpty: 'There is no audio on that machine.',
      volume: 'Volume',
      computerAlreadyOff: 'The computer was not on.',
      robot: 'A caretaker unit buried in scrap',
      robotDead: 'A caretaker unit, powered down',
      robotSwitch: 'Caretaker switch',
      radio: 'An old radio',
      tv: 'A television, switched off',
      newspaper: 'A damp newspaper',
      farm: 'A self-sufficiency growing plan',
      poster: 'A poster on the wall',
      notice: 'A notice on the wall',
      calendar: 'A calendar on the wall',
      toilet: 'A toilet in the corner',
      door: 'A door, sealed shut',
      shelf: 'A steel rack in the corner',
      diary: 'A diary',
      box: 'A tin box under the desk',
      stove: 'An iron stove, still burning',
      window: 'A window, taped shut',
      ladder: 'A ladder against the wall',
      breaker: 'The breaker box beside the toilet',
      floodMark: 'Old water marks on the left doorframe',
      cache: 'The seam in the door panel',
      sill: 'A tin can on the windowsill',
      photo: 'A photograph on the desk',
    },
    panels: {
      computer: {
        heading: 'A computer still running',
        worksTitle: 'Surviving work archive',
        unit: 'items',
        adTitle: 'Still taking commissions',
        adBody: 'If you are still alive, and you happen to need someone to build the thing — code, product, from idea to something you can stand on. I still do it.',
        adCta: 'Send an email',
        tabs: { archive: 'ARCHIVE', about: 'ABOUT', log: 'LOG', code: 'TERMINAL' },
        back: 'Back to archive',
        visit: 'Open live',
        code: 'Source',
        empty: 'The archive is no longer readable.',
        codeTitle: 'ROBOT CONTROL · JS',
        codeIntro: 'Write a few lines and make the caretaker unit in the room actually move. Hit run when you are ready.',
        codeHint: 'Available: robot.say(text) · robot.face(kind) · robot.turn(deg) · robot.wave() · robot.dance(pattern, sec) · robot.setCore(color) · robot.reset() · room.light(level) · room.flicker() · log(text)',
        run: 'Run',
        clear: 'Clear output',
        output: 'OUTPUT',
        logTitle: 'Room log',
        logIntro: 'One page torn each day. The boat comes, the water drops, and someone passes a share along.',
        logEmpty: 'No entries yet. Come back tomorrow.',
        resources: {
          power: 'Power',
          water: 'Water',
          food: 'Rations',
          boat: 'Boat visits',
          shared: 'QR charges',
        },
        choiceTitle: 'The extra share from the boat',
        choiceHint: 'One share. One destination.',
        choices: {
          keep: 'Keep it here',
          chargeRoom: 'Charge the room',
          chargeRobot: 'Charge P-9',
        },
      },
      robot: {
        heading: 'A half-scrapped caretaker unit',
        model: 'Caretaker type P-9',
        maker: 'HEZHONG INDUSTRIES · SERIAL 3088-P9-0417',
        body: 'Its lower half is buried in scrap. The right arm is gone. One small light still pulses in its chest, on and off, as if it still recognises people. It says it can still answer questions.',
        deadBody: 'Its lower half is buried in scrap. The right arm is gone. The small light in its chest is out.',
        talk: 'Talk to it',
        wake: 'System online. I am here.',
        noPower: 'Power too low. P-9 did not wake.',
        offline: 'P-9 is not powered on.',
        statusOff: 'Powered off',
      },
      notice: {
        heading: 'DO NOT DRINK SEAWATER',
        masthead: 'NOTICE · SECTOR 07 RATION OFFICE',
        body: [
          'The salt in seawater will make you ill within three days.',
          'Fresh water: 1.5 litres per person per day. Collect by token only, no proxies.',
          'Boil rainwater before giving it to the children.',
        ],
        note: 'The corner has rotted away. The red stamp is still clear.',
      },
      calendar: {
        heading: 'A calendar on the wall',
        note: 'One page torn each day. Nobody knows which page the water stops at.',
      },
      toilet: {
        heading: 'A toilet in the corner',
        body: 'The tank is empty and the flush handle has seized. The seat, at least, is clean — the only thing in this room cleaner than the bed.',
        note: 'Sector 07 rule: water you can flush costs more than water you can drink.',
      },
      radio: {
        heading: 'The radio',
        body: 'The dial seized up years ago. You force it anyway, and it turns. Every other sound in the room is pressed flat under it.',
        signal: ['"…sshhh…"', '"…still… still… still…"', '"…do not drink the sea…"'],
        stations: [
          { freq: '87.3', label: 'Static, and now and then "do not drink the sea"' },
          { freq: '104.7', label: 'Faint, a machine whispering "still, still, still" close to your ear' },
          { freq: '121.5', label: 'Only static' },
        ],
        noPower: 'No power. The main breaker is in the box beside the toilet.',
      },
      tv: {
        heading: 'A television, switched off',
        body: 'You press the switch. The screen lights for a moment — all snow, as if someone had been raining inside it all night — then it goes dark again.',
        log: 'Last signal: 9 March 3071. One line kept looping: go higher, do not drink the sea, wait for a lit window.',
      },
      newspaper: {
        heading: 'A damp newspaper',
        masthead: 'THE TIDE LINE',
        date: '11 April 3088 · Page 2',
        headline: 'Sea rises another 0.7m; Sector 07 begins its retreat north',
        body: ['The supply boat came only once this month.', '"Move your water barrels to the roof. Rain is coming."', 'Column four: salt-tolerant crop trial list, 41 households.'],
      },
      poster: {
        heading: 'A poster on the wall',
        body: 'An advertisement from the old world; the sea rotted away its lower half. One line is still legible: "DRINK WITHOUT LIMIT · ANNUAL PURE WATER PASS". Someone added in red pen: do not believe it.',
      },
      photo: {
        heading: 'A photograph on the desk',
        body: 'Three people, one empty wall. The frame leans at the corner of the desk, its corners rubbed pale, the colour faded but not gone.',
      },
      farm: {
        heading: 'A self-sufficiency growing plan',
        note: 'On the back: wait for the next rain.',
        tasks: [
          { done: true, text: 'Inventory the seed bank · 41 strains still viable' },
          { done: true, text: 'Assemble rack three (balcony)' },
          { done: false, text: 'Run the rain pipe to the barrel · wait for rain' },
          { done: false, text: 'Trial salt-tolerant greens · observe 14 days' },
          { done: false, text: 'Build a grow light from dead batteries' },
          { done: false, text: 'Log everyone’s daily ration' },
        ],
      },
      door: {
        heading: 'A door, sealed shut',
        body: 'Water on the other side. Three steel beams, a whole year of work. Under the topmost beam, on the hinge side, the panel looks like it could be lifted — the paint in that seam is gone cleaner than anywhere else.',
      },
      shelf: {
        heading: 'A steel rack in the corner',
        body: 'A little is left on the top shelf: salt, cells, a few tins with illegible labels. Underneath sits a stack of written pages — swollen with damp, but the words still read.',
        listTitle: 'Manuscripts underneath',
        techTitle: 'Technical notes in between',
        back: 'Put it back',
        empty: 'The pages have fused into one block.',
        tucked: 'Tucked at the very back of the rack: a small packet of white sugar, still sealed. Written on it: "for a birthday".',
      },
      diary: {
        heading: 'A diary',
        byline: 'The handwriting gets larger towards the end, as if the hand had grown unsteady.',
        entries: [
          { date: '03.02', text: 'Finished the third growing rack today. The seed is last year’s. Let it sprout, please.' },
          { date: '03.19', text: 'Two more households left upstairs. They left a barrel of water and would not take anything.' },
          { date: '04.11', text: 'The supply boat was six days late. The paper says the sea rose again. I moved the barrels to the roof.' },
          { date: '04.30', text: 'The caretaker is stuck in the scrap up to its waist. Only the top half still talks. The light in its chest is still on, as if waiting for me.' },
          { date: '05.08', text: 'It is all written down here now. If the day comes when I cannot write, turn to the last page.' },
        ],
        lastPage: 'The last page holds one line: the final four digits of the serial. Hold on to them and you will not forget.',
      },
      box: {
        heading: 'A tin box under the desk',
        body: 'An old tin box, four-digit lock, rusted but still moving freely. A tag on the lid: "SECTOR 07 RATION · PRIVATE".',
        tag: 'SECTOR 07 RATION · PRIVATE',
        prompt: 'FOUR DIGITS',
        hint: 'The diary says: the last four digits of the serial.',
        wrong: 'The latch springs back. Something thuds dully inside the box.',
        cleared: 'CLEAR',
        locked: 'LOCKED',
        open: 'OPEN',
      },
      stove: {
        heading: 'An iron stove, still burning',
        body: 'It burns the furniture, taken apart piece by piece. Orange light leaks from the seams — the only thing left in this room that heats itself.',
        log: 'Written beside it in charcoal: two blocks a day. When this month’s are gone, all that is left is the wall.',
      },
      window: {
        heading: 'A window, taped shut',
        body: 'Salt on the glass, layer over layer. You wipe a small patch clear and look out.',
        sighting: 'The sea is flat to the edge of seeing. Far off, the black shape of a supply boat drifts slowly from left to right, and takes a long time to finish.',
        darkSighting: 'Nothing on the water. The lamp is out — they cannot see this place.',
        marks: 'On the inner sill, forty-seven scratches in a row. The deepest ones have pale edges.',
      },
      ladder: {
        heading: 'A ladder against the wall',
        body: 'The ladder goes up to the roof. Climb it and the wind tastes of salt. There is no path up there, no other buildings — only open sea, still rising.',
        note: 'The top rung is polished bright. A cut wire end hangs beside it.',
      },
      breaker: {
        heading: 'The breaker box beside the toilet',
        body: 'A row of old levers, a lamp that barely lights. A cable leaves the bottom and goes into the wall — the other end is not in this room.',
        note: 'Two words cut beside the lamp: SHARE / 3088.',
        mainLabel: 'MAIN',
        mainOn: 'closed',
        mainOff: 'tripped · push up',
        signal: 'Scan to charge',
        signalProgress: '{used}/{total}',
        qrAlt: 'Official account QR code',
        beacon: 'Copy coordinates',
        beaconCopied: 'Copied',
      },
      scene: {
        open: 'See the room changes',
        undo: 'Back to previous',
        redo: 'Back to newest',
        original: 'Back to original',
        pickHint: 'Click to switch to this version',
        reverted: 'This is the original room, empty. Pick any version above to see the changes.',
        source: 'Code in this version',
        empty: 'Nothing has been added to the room yet.',
        applied: 'Done. Pick another version in the list if it is wrong.',
        error: 'This code did not run:',
        hint: 'Changes apply immediately; click any version in the list to switch to it, or go back to the original.',
      },
      floodMark: {
        heading: 'Old water marks on the left doorframe',
        body: 'A row of fine scratches on the left frame of the door, with years bleached pale beside them. The lowest reads 2056; the highest, 3088.',
        note: 'Someone cut a line each time the water went down. It probably never went down again.',
      },
      cache: {
        heading: 'Under the topmost beam',
        sealed: 'There is a seam in the door panel, and a keyhole inside it. The paint is gone; the iron underneath is new.',
        noKey: 'The keyhole is empty. The key is on top of everything in the strongbox.',
        action: 'Pry it open with the key',
        opened: 'The cover swings out. Inside, on oilcloth: a bottle of fresh water, a packet of seeds. He never used any of it.',
        taken: 'The seeds go into your coat pocket. The water stays in the seam.',
        emptied: 'The cover hangs open. The oilcloth is still there, a water stain seeping from one corner.',
      },
      sill: {
        heading: 'The tin can on the windowsill',
        empty: 'An old tin can, filled with last year\u2019s soil. Hard enough to ring when you knock it.',
        noSeed: 'The soil is dry. You would need seeds.',
        action: 'Press the seeds into the soil',
        growing: [
          'The soil lifts in one small place. You did something today that nobody has done here in a long time.',
          'A shoot pushes out, pale and bent, almost white.',
          'Two small leaves open toward the light in the window seam. It does not care what is outside.',
        ],
      },
    },
  },
};
