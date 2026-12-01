'use client';

import { useEffect, useRef, useState } from 'react';
import { useChat } from '@/lib/use-chat';
import { queueSpeech, stopSpeech } from '@/lib/client-tts';
import ChatMarkdown from '@/components/ChatMarkdown';
import { canOperateRobot, consumePower, getRoomState, useRoomState } from '@/components/room/room-state';

const uiText = {
  zh: { thinking: '鹿码人正在思考…', online: '鹿码人 · 在线', reset: '新对话', placeholder: '输入消息，回车发送…', stop: '停', send: '发 ↗', you: '你', who: '鹿码人' },
  en: { thinking: 'LuMaRen is thinking…', online: 'LuMaRen · Online', reset: 'New chat', placeholder: 'Type a message, Enter to send…', stop: 'Stop', send: 'Send ↗', you: 'You', who: 'LuMaRen' },
} as const;

const robotText = {
  zh: { thinking: 'P-9 正在应答…', online: 'P-9 · 待机', who: 'P-9' },
  en: { thinking: 'P-9 is responding…', online: 'P-9 · Standing by', who: 'P-9' },
} as const;

export default function ChatPanel({
  greeting, suggestions, compact, locale = 'zh', persona = 'owner', onClose,
}: {
  greeting: string; suggestions: readonly string[]; compact?: boolean; locale?: 'zh' | 'en'; persona?: 'owner' | 'robot'; onClose?: () => void;
}) {
  const t = persona === 'robot' ? { ...uiText[locale], ...robotText[locale] } : uiText[locale];
  // 聊天面板可能被其它路径唤起：这里再做一次电量/开机校验，断电时 P-9 不应应答
  const roomState = useRoomState();
  // 「没电」和「被关掉」是两回事，提示要分开，不然玩家不知道该去按开关还是去充电
  const noPower = persona === 'robot' && !canOperateRobot();
  const switchedOff = persona === 'robot' && !roomState.robotOn;
  const robotDown = noPower || switchedOff;
  const { messages, streaming, error, send, stop, reset, clearError } = useChat(greeting, {
    persona,
    locale,
    // 边出字边说：每凑够一句就排进语音队列，不等整段回答结束
    onSentence: persona === 'robot' ? (text) => {
      // 关机或电量见底时只留文字，不发声、不多耗电
      if (!getRoomState().robotOn || !canOperateRobot()) return;
      consumePower(0.18 + Math.min(text.length, 160) * 0.002);
      queueSpeech(text, locale);
    } : undefined,
  });
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages]);

  useEffect(() => () => stopSpeech(), []);

  // 聊到一半断电：立刻停声停流，别让 P-9 在没电时继续回答
  useEffect(() => {
    if (!robotDown) return;
    stopSpeech();
    stop();
  }, [robotDown, stop]);

  const submit = (text?: string) => {
    const value = (text ?? input).trim();
    if (!value || streaming || robotDown) return;
    if (!text) setInput('');
    void send(value);
  };

  return (
    <div className={`chat-panel${compact ? ' compact' : ''}${persona === 'robot' ? ' room-chat' : ''}`}>
      <div className="chat-toolbar">
        <span className="mono chat-status"><span className={`chat-dot${streaming && !robotDown ? ' live' : ''}`} />{noPower
          ? (locale === 'zh' ? 'P-9 · 断电' : 'P-9 · NO POWER')
          : switchedOff
            ? (locale === 'zh' ? 'P-9 · 关机' : 'P-9 · OFF')
            : streaming ? t.thinking : t.online}</span>
        <div className="chat-toolbar-actions">
          <button className="chat-reset mono" onClick={() => { stopSpeech(); reset(); }} type="button">{t.reset}</button>
          {persona === 'robot' && onClose && (
            <button className="chat-close mono" type="button" onClick={onClose} aria-label={locale === 'en' ? 'Close' : '关闭'}>×</button>
          )}
        </div>
      </div>

      {error && (
        <div className="chat-error mono" role="alert">
          <span>{error}</span>
          <button type="button" onClick={clearError} aria-label={locale === 'en' ? 'Dismiss' : '知道了'}>×</button>
        </div>
      )}

      <div className="chat-scroll" ref={scrollRef}>
        {messages.map((message, index) => (
          <div className={`chat-msg ${message.role}`} key={index}>
            <span className="chat-who mono">{message.role === 'user' ? t.you : t.who}</span>
            <div className="chat-bubble">
              {message.role === 'assistant' && !message.content && streaming ? (
                <span className="chat-typing"><i /><i /><i /></span>
              ) : (
                <ChatMarkdown text={message.content} locale={locale} />
              )}
            </div>
          </div>
        ))}
      </div>

      {messages.length <= 2 && (
        <div className="chat-suggestions">
          {suggestions.map((suggestion) => (
            <button className="chat-chip" key={suggestion} type="button" disabled={streaming || robotDown} onClick={() => submit(suggestion)}>
              {suggestion}
            </button>
          ))}
        </div>
      )}

      <div className="chat-input-row">
        <textarea
          className="chat-input"
          rows={compact ? 1 : 2}
          placeholder={noPower
            ? (locale === 'zh' ? 'P-9 没有电，无法应答。' : 'P-9 has no power.')
            : switchedOff
              ? (locale === 'zh' ? 'P-9 关机了。先按下它胸口的开关。' : 'P-9 is off. Flip the switch on its chest first.')
              : t.placeholder}
          disabled={robotDown}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
        />
        {streaming ? (
          <button className="chat-send stop" type="button" onClick={() => { stopSpeech(); stop(); }}>{t.stop}</button>
        ) : (
          <button className="chat-send" type="button" onClick={() => submit()} disabled={robotDown || !input.trim()}>{t.send}</button>
        )}
      </div>
    </div>
  );
}