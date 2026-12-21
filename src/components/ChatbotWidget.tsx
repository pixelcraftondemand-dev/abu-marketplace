import React, { useState, useRef, useEffect, useId } from 'react';
import { X, ArrowRight, RotateCcw, Plus, Truck, Wrench, Search, ArrowUp } from 'lucide-react';
import { api, type AssistantReply } from '../services/api';
import { BlueCollarService, Category, Product } from '../types';
import { i18nKey, t } from '../lib/i18n';
import { formatMoney, type CurrencyCode } from '../lib/westAfrica';
import { useMarket } from '../lib/market';
import { arrowStep, clampPosition, parseStoredPosition, settleToSide, type FloatBounds } from '../lib/floatingButton';
import { KasiMascot } from './KasiMascot';

type ChatOrder = NonNullable<AssistantReply['orders']>[number];

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  /** Fixed words of the shop's own, translated when shown; AI replies are already in the person's language. */
  translate?: boolean;
  action?: {
    type: string;
    label: string;
    payload?: string;
  };
  products?: Product[];
  artisans?: BlueCollarService[];
  orders?: ChatOrder[];
}

interface ChatbotWidgetProps {
  onOpenMerchantHub: () => void;
  onOpenOrderTracking: () => void;
  onOpenLocationPicker: () => void;
  onSelectCategory: (category: Category) => void;
  onOpenCart: () => void;
  onOpenAuth?: () => void;
  /** Adds a product found in the chat to the cart. */
  onAddToCart?: (product: Product) => void;
  /** Opens the booking form for an artisan found in the chat. */
  onBookService?: (service: BlueCollarService) => void;
  /** The signed-in person's first name, for the greeting. */
  userName?: string;
}

const LAUNCHER_KEY = 'abu_assistant_position';
const LAUNCHER_MARGIN = 12;
const LAUNCHER_TOP = 72;

/** One-tap questions. `query` is what the assistant is sent; `ask` asks the person first instead. */
const QUICK_QUESTIONS: { label: string; query?: string; ask?: string }[] = [
  { label: i18nKey('Find a product'), ask: i18nKey('What are you looking for? Type a product, like rice or a solar lamp.') },
  { label: i18nKey('Where is my order?'), query: 'Where is my order?' },
  { label: i18nKey('Hire an artisan'), query: 'I want to hire an artisan' },
  { label: i18nKey('Delivery fees'), query: 'How much is delivery?' },
  { label: i18nKey('How do I pay?'), query: 'How can I pay?' },
  { label: i18nKey('Start selling'), query: 'How do I start selling on ABU?' },
];

const ORDER_STAGE: Record<string, string> = {
  placed: i18nKey('Order placed'),
  packed: i18nKey('Packed'),
  in_transit: i18nKey('On the way'),
  delivered: i18nKey('Delivered'),
};

/** **Bold** in a reply, as the AI writes it; everything else stays plain text. */
function Bold({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <React.Fragment key={i}>{part}</React.Fragment>,
      )}
    </>
  );
}

/** **bold**, and lines starting "* " or "- " (as the AI writes lists) shown as bullets. */
function Rich({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <>
      {lines.map((line, i) => {
        const bullet = /^\s*[*-]\s+(.*)$/.exec(line);
        const body = bullet ? <><span aria-hidden="true">• </span><Bold text={bullet[1]} /></> : <Bold text={line} />;
        return <React.Fragment key={i}>{i > 0 && '\n'}{body}</React.Fragment>;
      })}
    </>
  );
}

function greeting(userName?: string): ChatMessage {
  return {
    id: `welcome-${Date.now()}`,
    sender: 'assistant',
    translate: true,
    text: userName
      ? t('Hi {name}! I can find things on ABU, check your orders or book an artisan. What do you need?', { name: userName })
      : i18nKey('Hi! I can find things on ABU, check your orders or book an artisan. What do you need?'),
  };
}

export const ChatbotWidget: React.FC<ChatbotWidgetProps> = ({
  onOpenMerchantHub,
  onOpenOrderTracking,
  onOpenLocationPicker,
  onSelectCategory,
  onOpenCart,
  onOpenAuth,
  onAddToCart,
  onBookService,
  userName,
}) => {
  const market = useMarket();
  const [isOpen, setIsOpen] = useState(false);
  const [inputMessage, setInputMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => [greeting(userName)]);
  const [added, setAdded] = useState<Record<string, boolean>>({});

  // Greet by name once the account loads, as long as the chat has not started.
  useEffect(() => {
    setMessages((prev) => (prev.length === 1 && prev[0].sender === 'assistant' ? [greeting(userName)] : prev));
  }, [userName]);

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

  const handleSendMessage = async (textToSend?: string, shownAs?: string) => {
    const text = (textToSend || inputMessage).trim();
    if (!text || isLoading) return;

    const userMessage: ChatMessage = { id: `usr-${Date.now()}`, sender: 'user', text: shownAs ?? text };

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
        action: response.action,
        products: response.products,
        artisans: response.artisans,
        orders: response.orders,
      };
      setMessages((prev) => [...prev, assistantMessage]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `ast-${Date.now()}`,
          sender: 'assistant',
          translate: true,
          text: i18nKey('I could not reach the shop just now. Check your connection and try again.'),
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

  const askQuick = (q: (typeof QUICK_QUESTIONS)[number]) => {
    if (q.ask) {
      setMessages((prev) => [...prev, { id: `ask-${Date.now()}`, sender: 'assistant', text: q.ask!, translate: true }]);
      inputRef.current?.focus();
      return;
    }
    if (q.query) handleSendMessage(q.query, t(q.label));
  };

  const handleResetChat = () => {
    setMessages([greeting(userName)]);
    setAdded({});
  };

  const addFromChat = (product: Product) => {
    onAddToCart?.(product);
    setAdded((prev) => ({ ...prev, [product.id]: true }));
  };

  const money = (amount: number, currency?: string) =>
    formatMoney(amount, (currency as CurrencyCode) || 'SLE', market.language);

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
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            className="hidden sm:flex items-center gap-2 bg-white dark:bg-[#0E1E2C] text-[#002541] dark:text-[#E6EEF5] px-3.5 py-2 rounded-full shadow-lg border border-[#E7ECF0] dark:border-[#1E3346] text-xs font-semibold hover:shadow-xl transition-all hover:scale-105 cursor-pointer"
          >
            <span>{t('Ask Kasi, the ABU assistant')}</span>
          </button>

          <button
            type="button"
            onClick={openFromLauncher}
            onPointerDown={onLauncherPointerDown}
            onPointerMove={onLauncherPointerMove}
            onPointerUp={onLauncherPointerUp}
            onPointerCancel={onLauncherPointerUp}
            onKeyDown={onLauncherKeyDown}
            style={{ touchAction: 'none' }}
            className={`w-14 h-14 rounded-full bg-[#002541] hover:bg-[#0B3B60] shadow-xl flex items-center justify-center relative transition-transform select-none ring-2 ring-[#8df7c1]/40 focus:ring-[#8df7c1] focus:ring-offset-2 ${dragging ? 'scale-110 cursor-grabbing shadow-2xl' : 'hover:scale-105 active:scale-95 cursor-pointer'}`}
            title={t('Ask AI Assistant · drag to move')}
            aria-label={t('Open Chatbot')}
            aria-describedby={moveHintId}
          >
            <KasiMascot size={38} parcel={false} className="motion-safe:animate-[kasi-bob_3s_ease-in-out_infinite]" />
          </button>
          <span id={moveHintId} className="sr-only">
            {t('Drag the button, or use the arrow keys, to move it.')}
          </span>
        </div>
      )}

      {/* Chat window: the whole screen on a phone, a panel on larger screens */}
      {isOpen && (
        <div
          role="dialog"
          aria-label={t('Kasi, the ABU assistant')}
          className={`fixed inset-0 sm:inset-auto sm:bottom-5 ${launcherOnLeft ? 'sm:left-6' : 'sm:right-6'} z-50 sm:w-[400px] sm:h-[620px] sm:max-h-[86svh] bg-[#F4F6F8] dark:bg-[#08131C] sm:rounded-3xl shadow-2xl sm:border border-[#E1E8EF] dark:border-[#1B3347] flex flex-col overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-200`}
        >
          {/* Header */}
          <div className="bg-[#002541] text-white px-4 py-3 flex items-center gap-3 shrink-0">
            <div className="w-12 h-12 rounded-full bg-[#0B3B60] flex items-center justify-center shrink-0">
              <KasiMascot size={36} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[17px] font-extrabold leading-tight">{t('Kasi · ABU assistant')}</p>
              <p className="text-xs text-[#8df7c1] mt-0.5">{t('Finds products, orders and artisans')}</p>
            </div>
            <button
              type="button"
              onClick={handleResetChat}
              className="w-11 h-11 rounded-xl text-[#cce6fe] hover:text-white hover:bg-[#0B3B60] flex items-center justify-center transition-colors"
              title={t('Restart conversation')}
              aria-label={t('Restart conversation')}
            >
              <RotateCcw className="w-4.5 h-4.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="w-11 h-11 rounded-xl bg-[#0B3B60] hover:bg-[#144b77] text-white flex items-center justify-center transition-colors"
              title={t('Close chat')}
              aria-label={t('Close chat')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3" aria-live="polite">
            {messages.map((msg, index) => (
              <div key={msg.id} className={`flex flex-col gap-2 ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[85%] px-3.5 py-2.5 text-[15px] leading-relaxed whitespace-pre-line ${
                    msg.sender === 'user'
                      ? 'bg-[#00875A] text-white rounded-[18px] rounded-br-md'
                      : 'bg-white dark:bg-[#0E1E2C] text-[#10202E] dark:text-[#E6EEF5] border border-[#DCE3EA] dark:border-[#1B3347] rounded-[18px] rounded-bl-md'
                  }`}
                >
                  <Rich text={msg.translate ? t(msg.text) : msg.text} />
                </div>

                {/* One-tap questions under the greeting */}
                {index === 0 && msg.sender === 'assistant' && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {QUICK_QUESTIONS.map((q) => (
                      <button
                        key={q.label}
                        type="button"
                        onClick={() => askQuick(q)}
                        disabled={isLoading}
                        className="h-10 px-3.5 rounded-full border border-[#B9E4CF] dark:border-[#1F5B44] bg-[#E8F7EF] dark:bg-[#0D2A20] text-[#00613F] dark:text-[#8df7c1] text-[13px] font-bold hover:bg-[#d5f0e2] dark:hover:bg-[#123a2c] transition-colors disabled:opacity-50"
                      >
                        {t(q.label)}
                      </button>
                    ))}
                  </div>
                )}

                {msg.products && msg.products.length > 0 && (
                  <div className="grid grid-cols-2 gap-2.5 w-full">
                    {msg.products.map((p) => (
                      <article key={p.id} className="bg-white dark:bg-[#0E1E2C] border border-[#DCE3EA] dark:border-[#1B3347] rounded-2xl p-2 flex flex-col gap-1.5">
                        <img src={p.image} alt="" loading="lazy" className="w-full aspect-[4/3] object-cover rounded-xl bg-[#E6ECF1]" />
                        <h3 className="text-sm font-bold leading-snug line-clamp-2 text-[#10202E] dark:text-[#E6EEF5]">{p.title}</h3>
                        <div className="mt-auto flex items-center justify-between gap-1">
                          <span className="text-[15px] font-extrabold text-[#002541] dark:text-[#8df7c1]">{money(p.priceSLE, p.currency)}</span>
                          {onAddToCart && (
                            <button
                              type="button"
                              onClick={() => addFromChat(p)}
                              aria-label={`${t('Add to cart')}: ${p.title}`}
                              className="w-10 h-10 rounded-xl bg-[#00875A] hover:bg-[#00704a] text-white flex items-center justify-center shrink-0"
                            >
                              <Plus className="w-5 h-5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        {added[p.id] && (
                          <button type="button" onClick={onOpenCart} className="text-left text-xs font-bold text-[#00704A] dark:text-[#8df7c1] underline underline-offset-2">
                            {t('Added · view cart')}
                          </button>
                        )}
                      </article>
                    ))}
                  </div>
                )}

                {msg.artisans && msg.artisans.length > 0 && (
                  <div className="flex flex-col gap-2 w-full">
                    {msg.artisans.map((a) => (
                      <article key={a.id} className="bg-white dark:bg-[#0E1E2C] border border-[#DCE3EA] dark:border-[#1B3347] rounded-2xl p-3 flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-[#E8F7EF] dark:bg-[#0D2A20] text-[#00704A] dark:text-[#8df7c1] flex items-center justify-center shrink-0">
                          <Wrench className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h3 className="text-sm font-bold truncate text-[#10202E] dark:text-[#E6EEF5]">{a.title}</h3>
                          <p className="text-xs text-[#4A5E70] dark:text-[#9FB3C4] truncate">
                            {a.locationHub} · {money(a.calloutFeeSLE)}
                          </p>
                        </div>
                        {onBookService && (
                          <button
                            type="button"
                            onClick={() => {
                              setIsOpen(false);
                              onBookService(a);
                            }}
                            className="h-10 px-4 rounded-xl bg-[#00875A] hover:bg-[#00704a] text-white text-sm font-bold shrink-0"
                          >
                            {t('Book')}
                          </button>
                        )}
                      </article>
                    ))}
                  </div>
                )}

                {msg.orders && msg.orders.length > 0 && (
                  <div className="flex flex-col gap-2 w-full">
                    {msg.orders.map((o) => (
                      <article key={o.trackingNumber} className="bg-white dark:bg-[#0E1E2C] border border-[#DCE3EA] dark:border-[#1B3347] rounded-2xl p-3 flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-[#FFF1E3] dark:bg-[#2A1C0E] text-[#B45A0A] dark:text-[#F7B977] flex items-center justify-center shrink-0">
                          <Truck className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h3 className="text-sm font-bold text-[#10202E] dark:text-[#E6EEF5]">{t(ORDER_STAGE[o.status] ?? ORDER_STAGE.placed)}</h3>
                          <p className="text-xs text-[#4A5E70] dark:text-[#9FB3C4] truncate">
                            {o.trackingNumber} · {money(o.total, o.currency)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setIsOpen(false);
                            onOpenOrderTracking();
                          }}
                          className="h-10 px-4 rounded-xl border border-[#B9E4CF] dark:border-[#1F5B44] text-[#00613F] dark:text-[#8df7c1] text-sm font-bold shrink-0"
                        >
                          {t('Track')}
                        </button>
                      </article>
                    ))}
                  </div>
                )}

                {msg.action && (
                  <button
                    type="button"
                    onClick={() => handleActionClick(msg.action!)}
                    className="inline-flex items-center gap-1.5 h-10 px-4 bg-[#00875A] hover:bg-[#00704a] text-white text-sm font-bold rounded-xl transition-all"
                  >
                    <span>{t(msg.action.label)}</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}

            {isLoading && (
              <div className="flex items-center gap-2" role="status">
                <KasiMascot size={28} parcel={false} className="motion-safe:animate-bounce" />
                <span className="text-sm text-[#4A5E70] dark:text-[#9FB3C4]">{t('Kasi is looking…')}</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="p-3 bg-white dark:bg-[#0B1924] border-t border-[#DCE3EA] dark:border-[#1B3347] flex items-center gap-2 shrink-0"
          >
            <label htmlFor={`${moveHintId}-ask`} className="sr-only">{t('Ask Kasi')}</label>
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4.5 h-4.5 text-[#6B7C8C]" aria-hidden="true" />
              <input
                id={`${moveHintId}-ask`}
                ref={inputRef}
                type="text"
                enterKeyHint="send"
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                placeholder={t('Ask about products, orders, delivery…')}
                className="w-full h-12 pl-10 pr-3.5 bg-[#F4F6F8] dark:bg-[#0E1E2C] text-[#10202E] dark:text-[#E6EEF5] placeholder-[#6B7C8C] text-[15px] rounded-2xl border border-[#C9D3DC] dark:border-[#1E3346] focus:border-[#00875A] focus:bg-white dark:focus:bg-[#0E1E2C] transition-all"
              />
            </div>
            <button
              type="submit"
              disabled={!inputMessage.trim() || isLoading}
              className="w-12 h-12 rounded-2xl bg-[#00875A] hover:bg-[#00704a] disabled:bg-[#C9D3DC] dark:disabled:bg-[#1E3346] text-white flex items-center justify-center transition-colors shrink-0 disabled:cursor-not-allowed"
              title={t('Send message')}
              aria-label={t('Send message')}
            >
              <ArrowUp className="w-5 h-5" aria-hidden="true" />
            </button>
          </form>
        </div>
      )}
    </>
  );
};
