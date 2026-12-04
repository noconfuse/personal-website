'use client';

/**
 * 箱子打开后铺在屏幕上的东西。
 * 全部是画出来的物件：钥匙、工作证、配给卡，和四张手抄旧纸。
 * 合照不在这里：它在桌上，是电脑图集里的那一张。
 * 只有物件本身的字，没有说明文字。
 */
import { useEffect } from 'react';
import type { Locale } from '@/config/site';

const INK = '#332f27';
const INK_SOFT = '#5b5344';
const PAPER = '#d3c9ad';
const PAPER_DARK = '#b6aa8c';
const EDGE = '#9b8f72';
const SERIF = "'Songti SC','Noto Serif SC',Georgia,serif";
const MONO = "ui-monospace,'SF Mono',Menlo,monospace";

function Key() {
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label="钥匙">
      <g transform="rotate(-22 100 100)">
        <path d="M70 78 C 54 62 56 40 76 36 C 96 32 106 50 98 64" fill="none" stroke="#7d6743" strokeWidth="3.2" strokeLinecap="round" />
        <path d="M70 78 C 58 76 52 84 56 92" fill="none" stroke="#7d6743" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="72" cy="104" r="23" fill="#9c7c42" stroke="#6b5026" strokeWidth="2" />
        <circle cx="72" cy="104" r="9.5" fill="#15130f" />
        <rect x="92" y="98" width="74" height="12.5" rx="3" fill="#9c7c42" stroke="#6b5026" strokeWidth="1.5" />
        <rect x="148" y="108" width="9" height="19" rx="2" fill="#9c7c42" stroke="#6b5026" strokeWidth="1.3" />
        <rect x="160" y="108" width="8" height="13" rx="2" fill="#9c7c42" stroke="#6b5026" strokeWidth="1.3" />
        <path d="M96 92 L164 92" stroke="#c6a768" strokeWidth="1.4" opacity=".55" />
        <text x="97" y="95" fontSize="7" fontFamily={MONO} letterSpacing="1.4" fill="#5b421c">0417</text>
        <circle cx="118" cy="106" r="1.6" fill="#6b4f24" opacity=".7" />
        <circle cx="134" cy="103" r="1.1" fill="#6b4f24" opacity=".6" />
        <circle cx="152" cy="107" r="1.3" fill="#6b4f24" opacity=".5" />
      </g>
    </svg>
  );
}

function Badge() {
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label="工作证">
      <g transform="rotate(-2 100 100)">
        <rect x="24" y="44" width="152" height="112" rx="3" fill={PAPER} stroke={EDGE} strokeWidth="1" />
        <rect x="24" y="44" width="152" height="24" fill="#3d4c55" />
        <text x="32" y="60" fontSize="8" fontFamily={MONO} letterSpacing=".8" fill="#e7e4d8">第七区 / SECTOR 07</text>
        <text x="32" y="94" fontSize="17" fontFamily={SERIF} fontWeight="600" fill="#2f2c26">鹿码人</text>
        <text x="32" y="110" fontSize="7.4" fontFamily={SERIF} fill="#4b4638">独立开发者 / 全栈工程师</text>
        <rect x="128" y="78" width="34" height="42" fill="#6b6658" />
        <circle cx="145" cy="92" r="7" fill="#a8a292" opacity=".8" />
        <path d="M133 120 C133 106 138 100 145 100 C152 100 157 106 157 120 Z" fill="#8f8a7c" opacity=".8" />
        <text x="32" y="144" fontSize="7.2" fontFamily={MONO} letterSpacing=".6" fill="#5a5346">3088-P9-0417</text>
        <path d="M108 122 C124 112 140 118 152 138 C160 148 140 156 124 152 C110 148 100 132 108 122 Z" fill="#e0d6ba" opacity=".65" />
        <path d="M28 46 L40 46 L34 60 Z" fill="#e3dac1" opacity=".3" />
      </g>
    </svg>
  );
}

function Ration() {
  const cards = [
    { year: '2056', amount: '2.0 L', x: 26, y: 52, r: -3.2 },
    { year: '2094', amount: '1.8 L', x: 30, y: 96, r: 1.4 },
    { year: '3088', amount: '1.5 L', x: 24, y: 140, r: -1.8 },
  ];
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label="配给卡">
      {cards.map((card) => (
        <g key={card.year} transform={`rotate(${card.r} ${card.x + 74} ${card.y + 21})`}>
          <rect x={card.x} y={card.y} width="148" height="42" rx="2" fill="#ded4b9" stroke="#a3977a" strokeWidth="1" />
          <text x={card.x + 10} y={card.y + 26} fontSize="13" fontFamily={MONO} fontWeight="600" fill="#3c372c">{card.year}</text>
          <text x={card.x + 54} y={card.y + 19} fontSize="8" fontFamily={SERIF} fill="#5a5346">淡水配给</text>
          <text x={card.x + 138} y={card.y + 33} fontSize="13" fontFamily={MONO} fontWeight="600" textAnchor="end" fill="#2f2c26">{card.amount}</text>
          <path d={`M${card.x + 96} ${card.y + 8} L${card.x + 96} ${card.y + 34}`} stroke="#a3977a" strokeWidth=".8" strokeDasharray="2 2" />
        </g>
      ))}
    </svg>
  );
}

export function Water() {
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label="淡水">
      <path d="M82 46 L118 46 L120 66 C132 76 138 92 138 110 L138 152 C138 162 130 168 120 168 L80 168 C70 168 62 162 62 152 L62 110 C62 92 68 76 80 66 Z" fill="#64827b" fillOpacity=".42" stroke="#4a625d" strokeWidth="2" />
      <rect x="88" y="32" width="24" height="16" rx="2" fill="#33434a" />
      <path d="M62 108 C 80 104 88 112 100 110 C 114 108 124 104 138 108 L138 152 C138 162 130 168 120 168 L80 168 C70 168 62 162 62 152 Z" fill="#46605c" fillOpacity=".55" />
      <rect x="66" y="104" width="68" height="34" rx="1" fill="#d8cfb4" stroke="#b0a587" strokeWidth=".8" />
      <text x="100" y="120" fontSize="11" fontFamily={SERIF} fontWeight="600" textAnchor="middle" fill="#3a3529">淡水</text>
      <text x="100" y="132" fontSize="8" fontFamily={MONO} textAnchor="middle" fill="#5a5346">1.5 L</text>
      <path d="M74 74 C 82 82 82 96 76 104" stroke="#c9d6d0" strokeWidth="2" opacity=".4" fill="none" />
      <g fill="#b9c9c3" opacity=".45">
        <circle cx="96" cy="146" r="1.6" />
        <circle cx="108" cy="154" r="1.2" />
        <circle cx="118" cy="142" r="1.4" />
        <circle cx="90" cy="158" r="1" />
      </g>
    </svg>
  );
}

export function Seeds() {
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label="种子">
      <path d="M62 48 L138 48 L138 162 L62 162 Z" fill="#b6a684" stroke="#8e7f60" strokeWidth="1.4" />
      <path d="M62 48 L100 64 L138 48" fill="#a69673" stroke="#8e7f60" strokeWidth="1.2" />
      <path d="M62 48 L138 48" stroke="#8e7f60" strokeWidth="1.4" />
      <path d="M66 54 L66 158" stroke="#cbbd9d" strokeWidth="1" strokeDasharray="3 4" opacity=".8" />
      <path d="M134 54 L134 158" stroke="#8e7f60" strokeWidth="1" strokeDasharray="3 4" opacity=".6" />
      <g transform="translate(100 100)">
        <path d="M0 18 L0 -2" stroke="#4e5a45" strokeWidth="2" strokeLinecap="round" />
        <path d="M0 6 C -12 6 -18 -2 -16 -10 C -8 -10 -1 -4 0 6 Z" fill="#5c6b50" />
        <path d="M0 0 C 10 0 16 -8 14 -16 C 6 -16 0 -9 0 0 Z" fill="#6d7d5c" />
      </g>
      <text x="100" y="146" fontSize="12" fontFamily={SERIF} fontWeight="600" textAnchor="middle" fill="#3c362a">种子</text>
      <text x="100" y="157" fontSize="7" fontFamily={MONO} textAnchor="middle" fill="#5f5545">41 品系</text>
    </svg>
  );
}

function Clipping() {
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label="剪报残角">
      <g transform="rotate(-3 100 86)">
        <path d="M34 34 L166 28 L170 124 L38 132 Z" fill={PAPER} stroke={EDGE} strokeWidth="1" />
        <rect x="46" y="44" width="64" height="4" fill="#8d8470" opacity=".55" />
        <rect x="46" y="52" width="104" height="4" fill="#8d8470" opacity=".4" />
        <rect x="46" y="60" width="86" height="4" fill="#8d8470" opacity=".4" />
        <text x="46" y="90" fontSize="10.2" fontFamily={SERIF} fill="#2f2b22">有什么可以帮你的。</text>
        <ellipse cx="94" cy="86" rx="63" ry="16" fill="none" stroke="#8a4a34" strokeWidth="1.3" transform="rotate(-1.5 94 86)" />
        <rect x="46" y="100" width="72" height="3.4" fill="#8d8470" opacity=".35" />
        <rect x="46" y="108" width="96" height="3.4" fill="#8d8470" opacity=".3" />
        <path d="M38 132 L42 126 L48 131 L56 127" stroke={EDGE} strokeWidth="1" fill="none" opacity=".7" />
      </g>
      <g transform="rotate(3 100 158)">
        <rect x="48" y="136" width="108" height="46" fill="#cec4a7" stroke="#a89c7e" strokeWidth="1" />
        <text x="56" y="152" fontSize="7.6" fontFamily={SERIF} fill="#4a4235">那时候机器先学会问，</text>
        <text x="56" y="164" fontSize="7.6" fontFamily={SERIF} fill="#4a4235">后来才学会等。</text>
        <path d="M48 142 L156 142" stroke="#b6aa8c" strokeWidth=".8" strokeDasharray="2 3" opacity=".7" />
      </g>
    </svg>
  );
}

function Plate() {
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label="P-9 胸口铭牌">
      <path d="M42 46 L150 42 L154 62 L146 68 L157 86 L148 94 L158 112 L148 120 L156 138 L42 144 Z" fill="#8d8f8a" stroke="#5f615c" strokeWidth="1.5" />
      <g fill="#6f716b">
        <circle cx="52" cy="56" r="3" />
        <circle cx="52" cy="134" r="3" />
        <circle cx="142" cy="58" r="2.6" />
        <circle cx="140" cy="130" r="2.6" />
      </g>
      <text x="100" y="88" fontSize="11" fontFamily={SERIF} textAnchor="middle" letterSpacing=".6" fill="#3c3d38">让一切趋近完美。</text>
      <path d="M56 104 L132 101" stroke="#6b6d67" strokeWidth=".8" opacity=".55" />
      <g transform="rotate(5 116 158)">
        <rect x="74" y="136" width="86" height="40" fill="#d8ceb2" stroke="#aa9e80" strokeWidth="1" />
        <text x="81" y="151" fontSize="7.2" fontFamily={SERIF} fill="#40392c">后面半页被撕了。</text>
        <text x="81" y="164" fontSize="7.2" fontFamily={SERIF} fill="#40392c">这一句，它没有停过。</text>
      </g>
      <circle cx="92" cy="60" r="3" fill="#7a4f27" opacity=".35" />
      <circle cx="118" cy="126" r="2.4" fill="#7a4f27" opacity=".4" />
    </svg>
  );
}

function Rubbing() {
  const marks = [
    { y: 54, year: '2056' },
    { y: 74, year: '2094' },
    { y: 94, year: '2187' },
    { y: 114, year: '2431' },
    { y: 134, year: '3088' },
  ];
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label="水痕拓印">
      <path d="M32 26 L168 30 L166 178 L34 174 Z" fill="#cfc5a8" stroke="#a99d80" strokeWidth="1" />
      <g stroke="#6b6350" strokeWidth="1.3" fill="none" opacity=".75">
        {marks.map((mark) => (
          <path key={mark.year} d={`M42 ${mark.y} C 58 ${mark.y - 4} 74 ${mark.y + 4} 92 ${mark.y} C 106 ${mark.y - 3} 116 ${mark.y + 3} 128 ${mark.y + 1}`} />
        ))}
      </g>
      <g fontFamily={MONO} fontSize="7.2" fill="#4a4235">
        {marks.map((mark) => (
          <text key={mark.year} x="158" y={mark.y + 3} textAnchor="end">{mark.year}</text>
        ))}
      </g>
      <text x="42" y="156" fontSize="7.6" fontFamily={SERIF} fill="#5d5341">每年都刻，没人教。</text>
      <text x="42" y="167" fontSize="7.6" fontFamily={SERIF} fill="#5d5341">刻的人换了几茬。</text>
    </svg>
  );
}

function Frequency() {
  return (
    <svg viewBox="0 0 200 200" role="img" aria-label="频率纸条">
      <path d="M52 26 L148 26 L148 118 L52 118 Z" fill="#d6cdb2" stroke="#a99d80" strokeWidth="1" />
      <path d="M52 118 L58 112 L66 118 L74 112 L84 118 L94 111 L104 118" fill="#d6cdb2" stroke="#a99d80" strokeWidth="1" />
      <g stroke="#8d8470" strokeWidth="1" opacity=".65">
        <path d="M62 38 L138 38" />
        <path d="M62 106 L138 106" />
      </g>
      <g stroke="#6b6350" strokeWidth="1" opacity=".5">
        {[0, 1, 2, 3, 4, 5, 6].map((index) => (
          <path key={index} d={`M${64 + index * 12} 98 L${64 + index * 12} ${index % 3 === 0 ? 90 : 94}`} />
        ))}
      </g>
      <text x="100" y="82" fontSize="27" fontFamily={MONO} fontWeight="600" textAnchor="middle" fill="#2f2b22" letterSpacing="1">104.7</text>
      <g transform="rotate(2 100 152)">
        <rect x="44" y="132" width="112" height="42" fill="#cec4a7" stroke="#a89c7e" strokeWidth="1" />
        <text x="52" y="150" fontSize="7.8" fontFamily={SERIF} fill="#4a4235">调到那里，</text>
        <text x="52" y="163" fontSize="7.8" fontFamily={SERIF} fill="#4a4235">然后关掉它。</text>
      </g>
    </svg>
  );
}

// 淡水、种子不在这里：它们藏在门里最上面那根钢梁下面，是这个屋子真正的家底
const ITEMS = [
  { key: 'key', node: <Key /> },
  { key: 'badge', node: <Badge /> },
  { key: 'ration', node: <Ration /> },
  { key: 'clipping', node: <Clipping /> },
  { key: 'plate', node: <Plate /> },
  { key: 'rubbing', node: <Rubbing /> },
  { key: 'frequency', node: <Frequency /> },
];

export default function BoxContents({ locale, onClose }: { locale: Locale; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="box-loot"
      role="dialog"
      aria-modal="true"
      aria-label={locale === 'zh' ? '箱子里的东西' : 'Inside the box'}
      onClick={onClose}
    >
      <div className="box-loot-board" onClick={(event) => event.stopPropagation()}>
        <button className="box-loot-close" type="button" onClick={onClose} aria-label={locale === 'zh' ? '关上' : 'Close'}>×</button>
        <div className="box-loot-grid">
          {ITEMS.map((item) => (
            <figure key={item.key} className="box-item">
              {item.node}
            </figure>
          ))}
        </div>
      </div>
    </div>
  );
}
