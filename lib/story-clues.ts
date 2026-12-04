/** 屋内线索只用于让 P-9 知道玩家看过什么，不展示进度，也不拼成总结。 */

export type ClueText = { zh: string; en: string };

export const CLUE_BY_HOTSPOT: Record<string, string> = {
  notice: 'clue:notice',
  door: 'clue:door',
  window: 'clue:boat',
  ladder: 'clue:roof',
  breaker: 'clue:breaker',
  floodMark: 'clue:floodMark',
  radio: 'clue:radio',
  newspaper: 'clue:newspaper',
  tv: 'clue:tv',
  diary: 'clue:status',
  box: 'clue:identity',
  robot: 'clue:robot',
};

export const CLUE_TEXT: Record<string, ClueText> = {
  'clue:notice': { zh: '告示：禁止饮用海水，每人每天 1.5 升淡水。', en: 'Notice: do not drink seawater; 1.5 L of fresh water a day.' },
  'clue:door': { zh: '门被三根钢梁封着，外面全是海。', en: 'The door is sealed by three steel beams; outside is only sea.' },
  'clue:boat': { zh: '窗台有 47 道刻痕，船偶尔经过。', en: 'Forty-seven notches on the sill; the boat comes now and then.' },
  'clue:roof': { zh: '梯子通天台，上面只有海，横档旁有一截断线。', en: 'The ladder reaches a roof with only sea; a cut wire hangs beside the top rung.' },
  'clue:breaker': { zh: '配电箱的线穿进墙里，灯旁刻着 SHARE / 3088。', en: 'The breaker cable goes into the wall; SHARE / 3088 is scratched beside the lamp.' },
  'clue:floodMark': { zh: '门左侧框上刻着几道水痕年份：2056、2094、2187、2431、3088，一道比一道高。', en: 'Water marks cut into the left doorframe: 2056, 2094, 2187, 2431, 3088 — each one higher.' },
  'clue:ration': { zh: '配给卡上的淡水从 2056 年的 2.0 L 降到 2094 年的 1.8 L，3088 年是 1.5 L。', en: 'Ration cards show fresh water falling from 2.0 L in 2056 to 1.8 L in 2094 and 1.5 L in 3088.' },
  'clue:radio': { zh: '收音机有三个频段：87.3 的旧新闻说「别喝海水」，104.7 有很轻的「还在」，121.5 是空台。', en: 'The radio has three bands: 87.3 carries an old news voice saying "do not drink the sea", 104.7 whispers "still, still, still", and 121.5 is empty static.' },
  'clue:newspaper': { zh: '3088 年 4 月 11 日的报纸：海平面再涨 0.7 米，第七区开始北撤。', en: 'The 11 April 3088 paper: sea up another 0.7 m; Sector 07 retreats north.' },
  'clue:tv': { zh: '电视最后信号是 3071 年，循环字幕：往高处走，别喝海水，等亮灯的窗。', en: 'The TV last signaled in 3071: go higher, do not drink the sea, wait for a lit window.' },
  'clue:status': { zh: '日记停在 05.08，字迹越写越大，最后一页留白。', en: 'The diary stops on 05.08; the writing grows large; the last page is blank.' },
  'clue:identity': { zh: '工作证：鹿码人，独立开发者 / 全栈工程师。', en: 'A work badge: LuMaRen, independent developer and full-stack engineer.' },
  'clue:robot': { zh: 'P-9 档案：和众工业制造，3081 年 11 月生产。', en: 'The P-9 record: made by Hezhong Industries in November 3081.' },
};
