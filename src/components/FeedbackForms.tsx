import React, { useEffect, useId, useRef, useState } from 'react';
import { Loader2, Star } from 'lucide-react';
import { t } from '../lib/i18n';

export const BOX =
  'w-full rounded border border-[#DCE1E5] bg-white px-2.5 py-2 text-base text-[#1A242D] focus:border-[#0B3B60] dark:border-[#1E2E3D] dark:bg-[#0E1720] dark:text-slate-100 dark:focus:border-[#38BDF8] sm:text-sm';

export const Problem: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p role="alert" className="rounded bg-[#ffdad6] p-2 text-xs font-semibold text-[#ba1a1a] dark:bg-red-950/40 dark:text-red-300">
    {children}
  </p>
);

/** Runs one step at a time and keeps the server's own words when it refuses. */
export function useSend(fallback: string) {
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const send = async (work: () => Promise<void>) => {
    if (sending) return;
    setSending(true);
    setProblem('');
    try {
      await work();
    } catch (error) {
      setProblem(error instanceof Error && error.message ? error.message : fallback);
    } finally {
      setSending(false);
    }
  };
  return { sending, problem, setProblem, send };
}

const TONES = {
  green: 'bg-[#00875A] text-white hover:bg-[#00704A]',
  navy: 'bg-[#0B3B60] text-white hover:bg-[#002541]',
  red: 'border border-[#ba1a1a] text-[#ba1a1a] hover:bg-[#ffdad6] dark:border-red-400/60 dark:text-red-300 dark:hover:bg-red-950/40',
  quiet:
    'border border-[#DCE1E5] text-[#0B3B60] hover:bg-[#F4F6F8] dark:border-[#2A3E50] dark:text-[#38BDF8] dark:hover:bg-[#1E2E3D]',
};
export type ButtonTone = keyof typeof TONES;

/** The look of every button on an order or a job. */
export const actionButton = (tone: ButtonTone) =>
  `flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded px-3 py-2 text-sm font-bold transition-colors disabled:opacity-50 ${TONES[tone]}`;

/** One step. When it cannot be taken back it asks first, so a slip of the thumb changes nothing. */
export const ActionButton: React.FC<{
  label: string;
  tone: ButtonTone;
  question?: string;
  /** What to say when the server cannot be reached. */
  fallback: string;
  onPress: () => Promise<void>;
}> = ({ label, tone, question, fallback, onPress }) => {
  const [asking, setAsking] = useState(false);
  const { sending, problem, send } = useSend(fallback);
  const box = useRef<HTMLDivElement | null>(null);
  // The question pushes the button down, often below the edge of a phone.
  useEffect(() => {
    if (asking) box.current?.scrollIntoView({ block: 'nearest' });
  }, [asking]);

  return (
    <div ref={box} className={`scroll-mb-4 space-y-2 ${asking || problem ? 'col-span-full' : ''}`}>
      {asking && <p className="text-xs font-semibold text-[#1A242D] dark:text-slate-200">{question}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => (question && !asking ? setAsking(true) : void send(onPress))}
          disabled={sending}
          aria-busy={sending}
          className={actionButton(tone)}
        >
          {sending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {label}
        </button>
        {asking && (
          <button type="button" onClick={() => setAsking(false)} disabled={sending} className={`${actionButton('quiet')} max-w-28`}>
            {t('Close')}
          </button>
        )}
      </div>
      {problem && <Problem>{problem}</Problem>}
    </div>
  );
};

/** Stars and an optional comment, about something this person really received. */
export const RatingForm: React.FC<{
  /** What the stars are for, and that they are shown without a name. */
  note: string;
  onSubmit: (rating: number, comment: string) => Promise<void>;
}> = ({ note, onSubmit }) => {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const { sending, problem, send } = useSend(t('Could not save your rating'));

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (rating > 0) void send(() => onSubmit(rating, comment.trim()));
      }}
    >
      <p className="text-xs text-[#5B6874] dark:text-slate-400">{note}</p>
      <div className="flex items-center gap-1" role="group" aria-label={t('Star rating')}>
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            onClick={() => setRating(star)}
            aria-label={star === 1 ? t('1 star') : t('{count} stars', { count: star })}
            aria-pressed={rating === star}
            className="cursor-pointer p-1 transition-transform hover:scale-110"
          >
            <Star
              className={`h-7 w-7 ${star <= rating ? 'fill-[#d97706] text-[#d97706]' : 'text-[#9aa5af] dark:text-slate-500'}`}
            />
          </button>
        ))}
        <span className="ml-1 text-xs font-semibold text-[#41474d] dark:text-slate-300">{rating > 0 ? `${rating}/5` : ''}</span>
      </div>
      <textarea
        value={comment}
        onChange={(event) => setComment(event.target.value)}
        maxLength={500}
        rows={2}
        placeholder={t('Anything other buyers should know? (optional)')}
        aria-label={t('Review comment')}
        className={BOX}
      />
      {problem && <Problem>{problem}</Problem>}
      <button
        type="submit"
        disabled={sending || rating < 1}
        className={actionButton('navy')}
      >
        {sending ? t('Saving…') : t('Submit rating')}
      </button>
    </form>
  );
};

/** A reason in the person's own words: a problem, a refusal, a change of plan. */
export const ReasonForm: React.FC<{
  label: string;
  placeholder?: string;
  submitLabel: string;
  /** The fewest characters that say something useful, and what to say when there are fewer. */
  minimum?: { length: number; message: string };
  /** What to say when the server cannot be reached. */
  fallback: string;
  onSubmit: (reason: string) => Promise<void>;
  onCancel: () => void;
  /** Anything else to choose, under the box. */
  children?: React.ReactNode;
}> = ({ label, placeholder, submitLabel, minimum, fallback, onSubmit, onCancel, children }) => {
  const id = useId();
  const [reason, setReason] = useState('');
  const { sending, problem, setProblem, send } = useSend(fallback);

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (minimum && reason.trim().length < minimum.length) {
          setProblem(minimum.message);
          return;
        }
        void send(() => onSubmit(reason.trim()));
      }}
    >
      <label htmlFor={id} className="block text-xs font-bold text-[#1A242D] dark:text-slate-200">
        {label}
      </label>
      <textarea
        id={id}
        value={reason}
        onChange={(event) => {
          setReason(event.target.value);
          setProblem('');
        }}
        rows={3}
        maxLength={500}
        placeholder={placeholder}
        className={BOX}
      />
      {children}
      {problem && <Problem>{problem}</Problem>}
      <div className="flex gap-2">
        <button type="submit" disabled={sending} className={actionButton('red')}>
          {sending ? t('Sending…') : submitLabel}
        </button>
        <button type="button" onClick={onCancel} disabled={sending} className={`${actionButton('quiet')} max-w-28`}>
          {t('Close')}
        </button>
      </div>
    </form>
  );
};
