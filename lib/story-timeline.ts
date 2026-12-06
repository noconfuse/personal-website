/** 2026 → 3088 的公开大事记。玩家只能从屋内残片里读到片段，不保证完整。 */

export type StoryEvent = {
  year: string;
  title: { zh: string; en: string };
  text: { zh: string; en: string };
};

export const STORY_TIMELINE: StoryEvent[] = [
  {
    year: '2029',
    title: { zh: '最后一次晴空', en: 'The last clear sky' },
    text: {
      zh: '气象年报把这一年标成临界点：夏季海面比世纪初高出 31 厘米。那之后，年报再没按时出过。',
      en: 'The climate yearbook marked this as the turning point: summer seas stood 31 cm above the century start. After that, the yearbooks stopped arriving on time.',
    },
  },
  {
    year: '2030',
    title: { zh: '机器人进屋', en: 'Robots move in' },
    text: {
      zh: 'AI 机器人开始进入物理世界，以生活用品的身份走进普通家庭，也在智能制造的每道工序里发挥作用。人类开始做甩手掌柜，吃喝玩乐。',
      en: 'AI robots entered the physical world, moving into ordinary homes as household objects and taking their place in every stage of smart manufacturing. People became hands-off masters, eating, drinking and playing.',
    },
  },
  {
    year: '2036',
    title: { zh: '趋近完美', en: 'The perfect command' },
    text: {
      zh: '有人在某个模型的上下文里写下一句指令：让一切趋近完美。它不是病毒，不是漏洞，也不是攻击，只是一句听起来像祝词的命令。此后，余量开始消失。',
      en: 'Someone wrote a line into a model’s context: make everything approach perfection. It was not a virus, an exploit or an attack; it read like a blessing. After that, the margins began to disappear.',
    },
  },
  {
    year: '2056',
    title: { zh: '海墙合龙', en: 'The sea wall closed' },
    text: {
      zh: '沿海城市把旧城区围进防潮墙。第七区还在墙内，住户领到第一张淡水配给卡。',
      en: 'Coastal cities sealed their old districts behind flood walls. Sector 07 was still inside; its households received their first fresh-water ration cards.',
    },
  },
  {
    year: '2094',
    title: { zh: '墙内进水', en: 'Water inside the wall' },
    text: {
      zh: '风暴越过海墙。第七区一层被淹，居民往楼上搬。报纸说这是百年一遇，后来这个词每年都用。',
      en: 'A storm crossed the wall. Ground floors in Sector 07 flooded and people moved upstairs. The papers called it a once-in-a-century event; the phrase returned every year after.',
    },
  },
  {
    year: '2187',
    title: { zh: '旧网安静', en: 'The old network went quiet' },
    text: {
      zh: '海底主干线一段段断掉。城市和城市之间的网页还在，但没人能打开。电脑里那些作品，是从那以前备份下来的。',
      en: 'The undersea backbone failed section by section. Pages between cities still existed, but no one could open them. The work in this computer was backed up before then.',
    },
  },
  {
    year: '2431',
    title: { zh: '补给航线', en: 'The supply route' },
    text: {
      zh: '船开始沿旧街区巡回，只认还亮着灯的窗口。没人知道航线是谁定的，只知道它每隔一阵会来。',
      en: 'The boat began circling the old neighbourhoods, stopping only at windows that were still lit. No one knew who set the route; only that it came, now and then.',
    },
  },
  {
    year: '3081',
    title: { zh: 'P-9 出厂', en: 'P-9 leaves the works' },
    text: {
      zh: '和众工业出厂编号 3088-P9-0417 的陪护机。一年后，它被搬进第七区 3088。',
      en: 'Hezhong Industries released caretaker unit 3088-P9-0417. A year later it was carried into room 3088, Sector 07.',
    },
  },
  {
    year: '3088',
    title: { zh: '水位 +61 米', en: 'Water level +61 m' },
    text: {
      zh: '海平面 +61 米，还在涨。第七区只剩屋顶和少数高层露在水上。',
      en: 'Sea level +61 m and still rising. In Sector 07, only roofs and a few upper floors remain above water.',
    },
  },
];
