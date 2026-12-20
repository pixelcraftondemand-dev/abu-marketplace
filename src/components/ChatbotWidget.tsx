import React, { useState, useRef, useEffect, useId } from 'react';
import { 
  MessageSquare, 
  X, 
  Send, 
  Bot, 
  User, 
  Sparkles, 
  ArrowRight, 
  RotateCcw,
  Minimize2,
  ChevronDown
} from 'lucide-react';
import { api } from '../services/api';
import { Category } from '../types';
import { i18nKey, t } from '../lib/i18n';
import { arrowStep, clampPosition, parseStoredPosition, settleToSide, type FloatBounds } from '../lib/floatingButton';

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  action?: {
    type: string;
    label: string;
    payload?: string;
  };
}

interface ChatbotWidgetProps {
  onOpenMerchantHub: () => void;
  onOpenOrderTracking: () => void;
  onOpenLocationPicker: () => void;
  onSelectCategory: (category: Category) => void;
  onOpenCart: () => void;
  onOpenAuth?: () => void;
}

const LAUNCHER_KEY = 'abu_assistant_position';
const LAUNCHER_MARGIN = 12;
const LAUNCHER_TOP = 72;

const QUICK_QUESTIONS = [
  { label: i18nKey('🏪 Create a Store'), query: 'How do I create a store or sell items as a vendor?' },
  { label: i18nKey('🚚 Delivery & Transit'), query: 'How does delivery and shipping work across Sierra Leone?' },
  { label: i18nKey('📦 Track My Order'), query: 'How can I track my order status?' },
  { label: i18nKey('⚡ Solar Stations'), query: 'Tell me about solar generators and backup power equipment.' },
  { label: i18nKey('🛠️ Trade Artisans'), query: 'Can I book blue-collar trade services like electricians?' },
  { label: i18nKey('💵 Payment Methods'), query: 'What payment methods are supported on Abu Marketplace?' },
];

export const ChatbotWidget: React.FC<ChatbotWidgetProps> = ({
  onOpenMerchantHub,
  onOpenOrderTracking,
  onOpenLocationPicker,
  onSelectCategory,
  onOpenCart,
  onOpenAuth,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [inputMessage, setInputMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-1',
      sender: 'assistant',
      text: i18nKey('Hello! Welcome to Abu Marketplace. Ask me about a product, a delivery, an order or opening a store.'),
      timestamp: i18nKey('Just now'),
    },
  ]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // The launcher can be dragged anywhere so it never sits on top of what the visitor is
  // reading. It settles against the nearer side and remembers its place between visits.
  const launcherRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startX: number; startY: number; offX: number; offY: number; moved: boolean; x: number; y: number } | null>(null);
  const justDragged = useRef(false);
  const [launcherPos, setLauncherPos] = useState<{ x: number; y: number } | null>(() => {
    try {
      return parseStoredPosition(localStorage.getItem(LAUNCHER_KEY));
    } catch {
      return null;
    }
  });
  const moveHintId = useId();
  const [dragging, setDragging] = useState(false);

  /** The screen the launcher may use: clear of the header and of the phone menu bar. */
  const launcherBounds = (): FloatBounds => {
    const el = launcherRef.current;
    const bar = document.querySelector<HTMLElement>('[data-bottom-bar]');
    const barHeight = bar && bar.getClientRects().length > 0 ? bar.getBoundingClientRect().height : 0;
    return {
      width: window.innerWidth,
      height: window.innerHeight,
      w: el?.offsetWidth ?? 56,
      h: el?.offsetHeight ?? 56,
      margin: LAUNCHER_MARGIN,
      top: LAUNCHER_TOP,
      reservedBottom: barHeight,
    };
  };
  const clampLauncher = (x: number, y: number) => clampPosition({ x, y }, launcherBounds());

  const saveLauncher = (next: { x: number; y: number }) => {
    setLauncherPos(next);
    try {
      localStorage.setItem(LAUNCHER_KEY, JSON.stringify(next));
    } catch {
      /* private browsing: the place is kept for this visit only */
    }
  };

  /** The arrow keys move the launcher for people who do not drag with a mouse or finger. */
  const onLauncherKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const step = arrowStep(e.key, e.shiftKey);
    if (!step) return;
    e.preventDefault();
    const box = launcherRef.current?.getBoundingClientRect();
    if (!box) return;
    saveLauncher(clampLauncher(box.left + step.x, box.top + step.y));
  };

  const onLauncherPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const box = launcherRef.current?.getBoundingClientRect();
    if (!box) return;
    drag.current = { startX: e.clientX, startY: e.clientY, offX: e.clientX - box.left, offY: e.clientY - box.top, moved: false, x: box.left, y: box.top };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onLauncherPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 6) return;
    if (!d.moved) {
      d.moved = true;
      setDragging(true);
    }
    const next = clampLauncher(e.clientX - d.offX, e.clientY - d.offY);
    // Kept here as well as in state: a quick flick can end before the screen redraws.
    d.x = next.x;
    d.y = next.y;
    setLauncherPos(next);
  };

  const onLauncherPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!d?.moved) return;
    justDragged.current = true;
    setDragging(false);
    // Settle against the side the button was let go on.
    saveLauncher(settleToSide(e.clientX, d.y, launcherBounds()));
  };

  const openFromLauncher = () => {
    // The click that ends a drag must not open the chat.
    if (justDragged.current) {
      justDragged.current = false;
      return;
    }
    setIsOpen(true);
  };

  // Keep the launcher on screen when the window is resized or a phone is turned.
  useEffect(() => {
    if (!launcherPos) return;
    const onResize = () => setLauncherPos((p) => (p ? clampLauncher(p.x, p.y) : p));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launcherPos === null]);

  const launcherOnLeft = !!launcherPos && launcherPos.x < window.innerWidth / 2;

  // Auto scroll to bottom
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
      setTimeout(() => inputRef.current?.focus(), 150);
    }
  }, [isOpen, messages, isLoading]);

  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend || inputMessage).trim();
    if (!text || isLoading) return;

    const userMessage: ChatMessage = {
      id: `usr-${Date.now()}`,
      sender: 'user',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const updatedHistory = [...messages, userMessage];
    setMessages(updatedHistory);
    setInputMessage('');
    setIsLoading(true);

    try {
      const response = await api.sendChatMessage(
        text, 
        updatedHistory.map((m) => ({ sender: m.sender, text: m.text }))
      );
      const assistantMessage: ChatMessage = {
        id: `ast-${Date.now()}`,
        sender: 'assistant',
        text: response.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        action: response.action,
      };
      setMessages((prev) => [...prev, assistantMessage]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `ast-${Date.now()}`,
          sender: 'assistant',
          text: i18nKey("I'm here to assist! You can ask about our catalog items, vendor stores, improving your account & sign-in experience, delivery routes across Sierra Leone, or order tracking."),
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleActionClick = (action: { type: string; label: string; payload?: string }) => {
    if (action.type === 'open_merchant') {
      onOpenMerchantHub();
    } else if (action.type === 'open_tracking') {
      onOpenOrderTracking();
    } else if (action.type === 'open_location') {
      onOpenLocationPicker();
    } else if (action.type === 'view_cart') {
      onOpenCart();
    } else if (action.type === 'open_auth') {
      onOpenAuth ? onOpenAuth() : onOpenMerchantHub();
    } else if (action.type === 'filter_category' && action.payload) {
      onSelectCategory(action.payload as Category);
    }
  };

  const handleResetChat = () => {
    setMessages([
      {
        id: 'welcome-reset',
        sender: 'assistant',
        text: i18nKey('Chat history cleared. How else can I assist you with shopping, selling, or account features today?'),
        timestamp: i18nKey('Just now'),
      },
    ]);
  };

  return (
    <>
      {/* Floating Trigger Button */}
      {!isOpen && (
        <div
          ref={launcherRef}
          data-testid="assistant-launcher"
          className={`fixed z-40 flex items-center gap-2 ${launcherPos ? '' : 'bottom-24 md:bottom-5 right-4 sm:right-6'} ${launcherOnLeft ? 'flex-row-reverse' : ''} ${dragging ? '' : 'transition-[left,top] duration-200 ease-out motion-reduce:transition-none'}`}
          style={launcherPos ? { left: launcherPos.x, top: launcherPos.y } : undefined}
        >
          {/* Quick Helper Teaser */}
          <button
            onClick={() => setIsOpen(true)}
            className="hidden sm:flex items-center gap-2 bg-white text-[#002541] px-3.5 py-2 rounded-full shadow-lg border border-[#E7ECF0] text-xs font-semibold hover:shadow-xl transition-all hover:scale-105 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#00875A]" />
            <span>{t('Questions? Ask AI Assistant')}</span>
          </button>

          {/* Main Floating Circle Button */}
          <button
            onClick={openFromLauncher}
            onPointerDown={onLauncherPointerDown}
            onPointerMove={onLauncherPointerMove}
            onPointerUp={onLauncherPointerUp}
            onPointerCancel={onLauncherPointerUp}
            onKeyDown={onLauncherKeyDown}
            style={{ touchAction: 'none' }}
            className={`w-13 h-13 rounded-full bg-[#002541] hover:bg-[#0B3B60] text-white shadow-xl flex items-center justify-center relative transition-transform select-none focus:ring-2 focus:ring-[#8df7c1] focus:ring-offset-2 ${dragging ? 'scale-110 cursor-grabbing shadow-2xl' : 'hover:scale-105 active:scale-95 cursor-pointer'}`}
            title={t('Ask AI Assistant · drag to move')}
            aria-label={t('Open Chatbot')}
            aria-describedby={moveHintId}
          >
            <MessageSquare className="w-6 h-6 text-[#8df7c1]" />
            <span className="absolute top-0 right-0 w-3.5 h-3.5 bg-[#00875A] border-2 border-white rounded-full"></span>
          </button>
          <span id={moveHintId} className="sr-only">
            {t('Drag the button, or use the arrow keys, to move it.')}
          </span>
        </div>
      )}

      {/* Responsive Chat Window */}
      {isOpen && (
        <div className={`fixed bottom-4 ${launcherOnLeft ? 'left-3 sm:left-6' : 'right-3 sm:right-6'} z-50 w-[calc(100vw-24px)] sm:w-[390px] h-[540px] max-h-[85svh] bg-white rounded-2xl shadow-2xl border border-[#E7ECF0] flex flex-col overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-200`}>
          {/* Header */}
          <div className="bg-[#002541] text-white px-4 py-3 flex items-center justify-between shrink-0 shadow-xs">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-[#0B3B60] border border-[#144b77] flex items-center justify-center relative">
                <Bot className="w-4 h-4 text-[#8df7c1]" />
                <span className="absolute bottom-0 right-0 w-2 h-2 bg-[#00875A] rounded-full ring-1 ring-[#002541]"></span>
              </div>
              <div>
                <div className="text-xs sm:text-sm font-bold flex items-center gap-1.5 leading-tight">
                  <span>{t('ABU Assistant')}</span>
                  <span className="bg-[#8df7c1]/20 text-[#8df7c1] text-[9px] px-1.5 py-0.5 rounded font-semibold uppercase">
                    {t('AI Support')}
                  </span>
                </div>
                <p className="text-[10px] text-[#cce6fe] leading-none mt-0.5">
                  {t('Instant Q&A · Sierra Leone Commerce')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={handleResetChat}
                className="p-1.5 text-[#cce6fe] hover:text-white hover:bg-[#0B3B60] rounded transition-colors cursor-pointer"
                title={t('Restart conversation')}
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setIsOpen(false)}
                className="p-1.5 text-[#cce6fe] hover:text-white hover:bg-[#0B3B60] rounded transition-colors cursor-pointer"
                title={t('Minimize chat')}
              >
                <Minimize2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setIsOpen(false)}
                className="p-1.5 text-[#cce6fe] hover:text-white hover:bg-[#0B3B60] rounded transition-colors cursor-pointer"
                title={t('Close chat')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Quick FAQ Pills Tray */}
          <div className="bg-[#F8FAFC] border-b border-[#E7ECF0] px-3 py-2 shrink-0">
            <div className="text-[10px] uppercase font-bold text-[#5B6773] tracking-wider mb-1.5">
              {t('Quick Questions:')}
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {QUICK_QUESTIONS.map((q, idx) => (
                <button
                  key={idx}
                  onClick={() => handleSendMessage(q.query)}
                  disabled={isLoading}
                  className="whitespace-nowrap px-2.5 py-1 bg-white hover:bg-[#0B3B60] hover:text-white text-[#1A242D] border border-[#DCE1E5] rounded-full text-[11px] font-medium transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                >
                  {t(q.label)}
                </button>
              ))}
            </div>
          </div>

          {/* Chat Messages Body */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-[#FCFCFD]">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-2.5 ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.sender === 'assistant' && (
                  <div className="w-7 h-7 rounded-full bg-[#002541] text-[#8df7c1] flex items-center justify-center shrink-0 mt-0.5">
                    <Bot className="w-3.5 h-3.5" />
                  </div>
                )}

                <div className={`max-w-[82%] flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`px-3.5 py-2.5 rounded-2xl text-xs sm:text-[13px] leading-relaxed ${
                      msg.sender === 'user'
                        ? 'bg-[#002541] text-white rounded-br-xs font-normal'
                        : 'bg-[#F1F4F8] text-[#1A242D] rounded-bl-xs border border-[#E1E8EF]'
                    }`}
                  >
                    <p className="whitespace-pre-line">{msg.sender === 'assistant' ? t(msg.text) : msg.text}</p>
                  </div>

                  {/* Optional Interactive Action Button */}
                  {msg.action && (
                    <button
                      onClick={() => handleActionClick(msg.action!)}
                      className="mt-1.5 inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#00875A] hover:bg-[#00704a] text-white text-[11px] font-bold rounded-lg shadow-2xs transition-all cursor-pointer hover:gap-2"
                    >
                      <span>{msg.action.label}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}

                  <span className="text-[9px] text-[#8E9AA6] mt-1 px-1">
                    {t(msg.timestamp)}
                  </span>
                </div>

                {msg.sender === 'user' && (
                  <div className="w-7 h-7 rounded-full bg-[#0B3B60] text-white flex items-center justify-center shrink-0 mt-0.5">
                    <User className="w-3.5 h-3.5 text-[#cce6fe]" />
                  </div>
                )}
              </div>
            ))}

            {/* Typing Indicator */}
            {isLoading && (
              <div className="flex gap-2.5 items-start">
                <div className="w-7 h-7 rounded-full bg-[#002541] text-[#8df7c1] flex items-center justify-center shrink-0 mt-0.5">
                  <Bot className="w-3.5 h-3.5" />
                </div>
                <div className="bg-[#F1F4F8] border border-[#E1E8EF] px-4 py-2.5 rounded-2xl rounded-bl-xs flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#002541] animate-bounce"></span>
                  <span className="w-2 h-2 rounded-full bg-[#002541] animate-bounce [animation-delay:0.2s]"></span>
                  <span className="w-2 h-2 rounded-full bg-[#002541] animate-bounce [animation-delay:0.4s]"></span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Input Box Footer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="p-2.5 bg-white border-t border-[#E7ECF0] flex items-center gap-2 shrink-0"
          >
            <input
              ref={inputRef}
              type="text"
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value)}
              placeholder={t('Type your question...')}
              className="flex-1 h-9.5 px-3.5 bg-[#F4F6F8] text-[#1A242D] placeholder-[#71787e] text-xs sm:text-sm rounded-full border border-transparent focus:border-[#0B3B60] focus:bg-white transition-all"
            />
            <button
              type="submit"
              disabled={!inputMessage.trim() || isLoading}
              className="w-9.5 h-9.5 rounded-full bg-[#002541] hover:bg-[#0B3B60] disabled:bg-[#DCE1E5] text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed"
              title={t('Send message')}
            >
              <Send className="w-4 h-4 text-white" />
            </button>
          </form>
        </div>
      )}
    </>
  );
};
