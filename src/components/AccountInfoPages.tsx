import React from 'react';
import { Lock, Trash2 } from 'lucide-react';
import { LEGAL_DOCS } from '../data/legal/legalDocs';
import { DELETION_FIRST, DELETION_KEEPS, DELETION_REMOVES } from '../lib/accountDeletion';
import { SITE_CONTACT } from '../lib/contact';
import { i18nKey, t } from '../lib/i18n';

/**
 * The two pages the app store listings link to: the privacy policy at /privacy and how to
 * delete an account at /delete-account. Both are ordinary shop pages, so they open in a
 * browser without signing in and inside the phone app alike.
 */

const CARD =
  'w-full rounded-lg border border-[#DCE1E5] bg-white p-4 dark:border-[#1E2E3D] dark:bg-[#111D27] sm:p-6';
const H2 = 'text-base font-extrabold text-[#1A242D] dark:text-white';
const BODY = 'text-sm leading-relaxed text-[#3F4B57] dark:text-slate-300';
const LINK = 'font-bold text-[#00704A] underline underline-offset-2 hover:text-[#005c3d] dark:text-[#8df7c1]';

/** An in-shop link that still works as a plain address (new tab, copy link, no script). */
const PageLink: React.FC<{ href: string; onOpen: () => void; children: React.ReactNode }> = ({ href, onOpen, children }) => (
  <a
    href={href}
    className={LINK}
    onClick={(event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      onOpen();
    }}
  >
    {children}
  </a>
);

const List: React.FC<{ items: string[]; ordered?: boolean }> = ({ items, ordered }) => {
  const Tag = ordered ? 'ol' : 'ul';
  return (
    <Tag className={`${ordered ? 'list-decimal' : 'list-disc'} space-y-1.5 pl-5 ${BODY} marker:font-bold marker:text-[#00875A]`}>
      {items.map((item) => (
        <li key={item}>{t(item)}</li>
      ))}
    </Tag>
  );
};

interface PrivacyPolicyViewProps {
  onOpenDeleteAccount: () => void;
}

export const PrivacyPolicyView: React.FC<PrivacyPolicyViewProps> = ({ onOpenDeleteAccount }) => {
  const doc = LEGAL_DOCS.find((entry) => entry.id === 'privacy-policy')!;
  return (
    <div className="mx-auto w-full max-w-[860px] px-3 py-5 sm:px-6">
      <article className={`${CARD} space-y-5`}>
        <header className="space-y-1.5 border-b border-[#E5E9EC] pb-4 dark:border-[#1E2E3D]">
          <div className="flex items-center gap-2">
            <Lock className="h-5 w-5 shrink-0 text-[#00875A]" />
            <h1 className="text-xl font-extrabold text-[#1A242D] dark:text-white sm:text-2xl">{doc.title}</h1>
          </div>
          <p className="text-xs font-semibold text-[#5B6773] dark:text-slate-400">
            {t('Effective {date}', { date: doc.effectiveDate })} · {t('Version {version}', { version: doc.version })}
          </p>
          <p className={BODY}>{doc.shortDescription}</p>
        </header>

        {doc.sections.map((section) => (
          <section key={section.heading} className="space-y-2">
            <h2 className={H2}>{section.heading}</h2>
            <p className={BODY}>{section.content}</p>
            {section.bullets && (
              <ul className={`list-disc space-y-1.5 pl-5 ${BODY} marker:text-[#00875A]`}>
                {section.bullets.map((bullet) => (
                  <li key={bullet}>{bullet}</li>
                ))}
              </ul>
            )}
          </section>
        ))}

        <footer className="rounded-lg border border-[#E5E9EC] bg-[#F5F7FA] p-4 dark:border-[#1E2E3D] dark:bg-[#0B1620]">
          <p className={BODY}>
            {t('Want to delete your account?')}{' '}
            <PageLink href="/delete-account" onOpen={onOpenDeleteAccount}>
              {t('See how to delete your account')}
            </PageLink>
          </p>
        </footer>
      </article>
    </div>
  );
};

interface DeleteAccountInfoViewProps {
  isSignedIn: boolean;
  onDeleteAccount: () => void;
  onOpenPrivacy: () => void;
}

export const DeleteAccountInfoView: React.FC<DeleteAccountInfoViewProps> = ({ isSignedIn, onDeleteAccount, onOpenPrivacy }) => (
  <div className="mx-auto w-full max-w-[860px] px-3 py-5 sm:px-6">
    <article className={`${CARD} space-y-6`}>
      <header className="space-y-3 border-b border-[#E5E9EC] pb-5 dark:border-[#1E2E3D]">
        <div className="flex items-center gap-2">
          <Trash2 className="h-5 w-5 shrink-0 text-rose-700 dark:text-rose-300" />
          <h1 className="text-xl font-extrabold text-[#1A242D] dark:text-white sm:text-2xl">{t('Delete your ABU account')}</h1>
        </div>
        <p className={BODY}>
          {t('You can delete your ABU Marketplace account yourself, at any time, on the website or in the ABU app. It happens straight away.')}
        </p>
        <div className="flex flex-col items-start gap-1.5">
          <button
            type="button"
            onClick={onDeleteAccount}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-800"
          >
            <Trash2 className="h-4 w-4" />
            <span>{t('Delete my account')}</span>
          </button>
          {!isSignedIn && <p className="text-xs text-[#5B6773] dark:text-slate-400">{t('You will be asked to sign in first.')}</p>}
        </div>
      </header>

      <section className="space-y-2">
        <h2 className={H2}>{t('How to delete it')}</h2>
        <List
          ordered
          items={[
            i18nKey('Sign in at www.abumarketplace.shop or in the ABU app.'),
            i18nKey('Open your account: tap Account at the top of the page.'),
            i18nKey('Choose Delete account, read what happens, and confirm.'),
          ]}
        />
      </section>

      <section className="space-y-2">
        <h2 className={H2}>{t('What is deleted')}</h2>
        <List items={DELETION_REMOVES} />
      </section>

      <section className="space-y-2">
        <h2 className={H2}>{t('What the stores keep')}</h2>
        <List items={DELETION_KEEPS} />
      </section>

      <section className="space-y-2">
        <h2 className={H2}>{t('What to finish first')}</h2>
        <p className={BODY}>{t('Your account cannot be deleted while you have:')}</p>
        <List items={DELETION_FIRST} />
      </section>

      <section className="space-y-2">
        <h2 className={H2}>{t("Can't sign in?")}</h2>
        <p className={BODY}>
          {t('Call us on {phone} or visit us at {address}, and tell us the email address you sign in with. We will delete the account for you.', {
            phone: SITE_CONTACT.phoneDisplay,
            address: SITE_CONTACT.addressLine,
          })}
        </p>
      </section>

      <p className={`border-t border-[#E5E9EC] pt-4 dark:border-[#1E2E3D] ${BODY}`}>
        <PageLink href="/privacy" onOpen={onOpenPrivacy}>
          {t('Read the privacy policy')}
        </PageLink>
      </p>
    </article>
  </div>
);
