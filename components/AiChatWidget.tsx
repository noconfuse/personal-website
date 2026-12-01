'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import ChatPanel from '@/components/ChatPanel';
import { getSiteConfig, type Locale } from '@/config/site';

export default function AiChatWidget({ locale = 'zh' }: { locale?: Locale }) {
  const [open, setOpen] = useState(false);
  const [persona, setPersona] = useState<'owner' | 'robot'>('owner');
  const pathname = usePathname();
  // 首页是 3D 房间：不常驻悬浮按钮，改由房间里的陪护机唤起
  const onHomePage = ['/', '/zh', '/en'].includes(pathname);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // 房间里的桌面/物品面板会自己处理 Esc：只关最上层，别把聊天一起带走。
      // 桌面现在是常驻挂载的，只有真正露出来的那一份才算「有面板」。
      if (document.querySelector('.win-os:not(.win-os-hidden), .room-dim')) return;
      setOpen(false);
    };
    // 房间里的陪护机通过这个事件唤起对话
    const openChat = (event: Event) => {
      // 房间里的陪护机唤起时用 P-9 人格，普通入口仍是站长本人
      const detail = (event as CustomEvent<{ persona?: string }>).detail;
      setPersona(detail?.persona === 'robot' ? 'robot' : 'owner');
      setOpen(true);
    };
    window.addEventListener('keydown', handler);
    window.addEventListener('luma:chat-open', openChat);
    return () => {
      window.removeEventListener('keydown', handler);
      window.removeEventListener('luma:chat-open', openChat);
    };
  }, []);

  const config = getSiteConfig(locale);

  return (
    <>
      {/* P-9 说话时不要遮罩：它要当着你的面去操作那台电脑，你得看得见 */}
      {open && persona !== 'robot' && <div className="chat-overlay" onClick={() => setOpen(false)} />}
      <div className={`chat-fab-wrap${open ? ' open' : ''}`}>
        {open && (
          <div className="chat-fab-panel">
            <ChatPanel
              key={persona}
              greeting={persona === 'robot' ? config.ai.robotGreeting : config.ai.greeting}
              suggestions={persona === 'robot' ? config.ai.robotSuggestions : config.ai.suggestions}
              persona={persona}
              compact
              locale={locale}
              onClose={() => setOpen(false)}
            />
          </div>
        )}
        {!onHomePage && (
          <button
            className="chat-fab"
            type="button"
            aria-label={locale === 'en' ? 'Chat with LuMaRen' : '和鹿码人聊聊'}
            onClick={() => {
              setPersona('owner');
              setOpen((value) => !value);
            }}
          >
            {open ? '×' : <span className="chat-fab-face">∞</span>}
          </button>
        )}
      </div>
    </>
  );
}