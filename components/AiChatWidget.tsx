'use client';

import { useEffect, useState } from 'react';
import ChatPanel from '@/components/ChatPanel';
import { getSiteConfig, type Locale } from '@/config/site';

export default function AiChatWidget({ locale = 'zh' }: { locale?: Locale }) {
  const [open, setOpen] = useState(false);
  // 内页悬浮入口已移除：现在只有房间里的陪护机通过 luma:chat-open 唤起 P-9
  const [persona, setPersona] = useState<'owner' | 'robot'>('robot');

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
      </div>
    </>
  );
}
