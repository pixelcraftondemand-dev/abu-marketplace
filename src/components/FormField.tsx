import React from 'react';
import { AlertCircle } from 'lucide-react';
import { t } from '../lib/i18n';

/**
 * One field of a form: its label, the input, and either a hint or what to fix. The input gets
 * its id, the error styling and the screen-reader link to the message.
 */
export const FormField: React.FC<{
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: React.ReactElement<React.InputHTMLAttributes<HTMLElement>>;
}> = ({ id, label, error, hint, children }) => {
  const noteId = `${id}-note`;
  const base =
    'w-full px-3 bg-white border rounded text-base sm:text-xs focus:border-[#0B3B60] ' +
    (children.type === 'textarea' ? 'py-2' : 'h-10') +
    (error ? ' border-[#C62828] dark:border-[#F87171]' : ' border-[#DCE1E5]');
  const input = React.cloneElement(children, {
    id,
    className: base,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error || hint ? noteId : undefined,
  });
  return (
    <div>
      <label htmlFor={id} className="block font-bold text-[#1A242D] mb-1">
        {t(label)}
      </label>
      {input}
      {error ? (
        <FieldError id={noteId}>{error}</FieldError>
      ) : hint ? (
        <p id={noteId} className="mt-1 text-[11px] text-[#5B6773] dark:text-slate-400">{t(hint)}</p>
      ) : null}
    </div>
  );
};

/** What to fix, under the field it is about. */
export const FieldError: React.FC<{ id?: string; children: React.ReactNode }> = ({ id, children }) => (
  <p id={id} className="mt-1 flex items-start gap-1 text-[11px] font-semibold text-[#C62828] dark:text-[#F87171]">
    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden="true" />
    <span>{children}</span>
  </p>
);
