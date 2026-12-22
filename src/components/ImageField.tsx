import React, { useRef, useState } from 'react';
import { ImagePlus, Loader2 } from 'lucide-react';
import { api } from '../services/api';
import { describeFailure } from '../lib/describeFailure';
import { i18nKey, t } from '../lib/i18n';
import { describeImageProblem, prepareStoreLogo, STORE_LOGO_MAX_BYTES } from '../lib/logoImage';

/** A photo from the phone, made small enough to send, or the address of one already online. */
export const ImageField: React.FC<{
  value: string;
  onChange: (url: string) => void;
  label?: string;
  noun?: string;
}> = ({ value, onChange, label = i18nKey('Product photo'), noun = 'photo' }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const upload = async (file: File) => {
    const problem = describeImageProblem(file);
    setError(problem || '');
    if (problem) return;
    setBusy(true);
    try {
      const prepared = await prepareStoreLogo(file);
      if (prepared.size > STORE_LOGO_MAX_BYTES) {
        setError(t('That image is still over 4 MB after resizing. Choose a smaller image.'));
        return;
      }
      onChange(await api.uploadStoreLogo(prepared));
    } catch (err) {
      setError(describeFailure(err, i18nKey('upload the image')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <label className="mb-1 block font-bold text-[#1A242D] dark:text-slate-200">{t(label)}</label>
      <div className="flex items-center gap-3">
        <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
          {value ? <img src={value} alt="" className="h-full w-full object-cover" /> : <ImagePlus className="h-5 w-5 text-slate-400" aria-hidden="true" />}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void upload(file);
            }}
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            className="inline-flex h-10 items-center gap-1.5 rounded border border-[#0B3B60] px-2.5 font-bold text-[#0B3B60] hover:bg-[#eaf5ff] disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
            {busy ? t('Uploading…') : noun === 'logo' ? (value ? t('Change logo') : t('Upload logo')) : value ? t('Change photo') : t('Upload photo')}
          </button>
          <input
            type="url"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={t('Or paste an image URL')}
            className="h-10 w-full rounded border border-[#DCE1E5] px-2 text-base sm:text-xs dark:border-slate-700 dark:bg-[#0E1720] dark:text-slate-100"
          />
          {error && <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">{error}</p>}
        </div>
      </div>
    </div>
  );
};
