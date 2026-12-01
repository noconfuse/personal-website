/**
 * 房间里的日期：真实日期 + 固定偏移。
 * 基准：2026-11-30 对应屋内的 3088-05-31，因此偏移 387705 天。
 * 改 ROOM_DAY_OFFSET 就能调整屋内时间线；每个真实日过去，墙上日期前进一天。
 */
const ROOM_DAY_OFFSET = 387705;
const DAY_MS = 24 * 60 * 60 * 1000;

export type RoomDate = {
  year: number;
  month: number;
  day: number;
  /** 周一=0 ... 周日=6，和墙上日历的列顺序一致 */
  weekdayFromMonday: number;
  key: string;
  zh: string;
  en: string;
};

const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export type RoomClock = {
  key: string;
  /** 本地时刻，真实时钟；屋内日期 + 当前时分秒 */
  time: string;
  zh: string;
  en: string;
};

/** 电脑桌面显示的屋内时间：日期跟墙上的日历走，时分秒跟真实时钟走 */
export function getRoomClock(now: Date = new Date()): RoomClock {
  const room = getRoomDate(now);
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
  return {
    key: room.key,
    time,
    zh: `${room.zh} ${time}`,
    en: `${room.en} ${time}`,
  };
}

export function getRoomDate(now: Date = new Date()): RoomDate {
  // 用本地日历日做基准，避免时区把「今天」推到前一天
  const localDay = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const d = new Date(localDay + ROOM_DAY_OFFSET * DAY_MS);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const weekdayFromMonday = (d.getUTCDay() + 6) % 7;
  const key = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return {
    year,
    month,
    day,
    weekdayFromMonday,
    key,
    zh: `${year} 年 ${month} 月 ${day} 日`,
    en: `${day} ${MONTHS_EN[month - 1]} ${year}`,
  };
}
