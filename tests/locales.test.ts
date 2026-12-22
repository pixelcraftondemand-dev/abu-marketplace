import assert from 'node:assert/strict';
import test from 'node:test';
import { TRANSLATIONS } from '../src/lib/translations.ts';
import { LANGUAGES, MACHINE_TRANSLATED, automaticLanguage, isLanguageCode, isRightToLeft, loadLanguage, setActiveLanguage, t } from '../src/lib/i18n.ts';
import { countryAt } from '../src/lib/deliveryLocation.ts';
import { countryName, formatMoney } from '../src/lib/westAfrica.ts';

/**
 * The local languages (Arabic, Hausa, Krio and the rest) are dictionaries keyed by the
 * English text. Each must cover the same text as French and Portuguese, keep every
 * {placeholder}, and carry nothing the screens no longer use.
 */
const english = new Set(TRANSLATIONS.map(([en]) => en));
const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join('|');

for (const code of MACHINE_TRANSLATED) {
  test(`${code}: covers every shop text, with the same placeholders and nothing extra`, async () => {
    const { DICTIONARY } = await import(`../src/lib/locales/${code}.ts`);
    const keys = Object.keys(DICTIONARY);
    assert.deepEqual(keys.filter((key) => !english.has(key)), [], 'left-over lines');
    assert.deepEqual([...english].filter((key) => !(key in DICTIONARY)), [], 'missing lines');
    const broken = keys.filter((key) => holes(DICTIONARY[key]) !== holes(key));
    assert.deepEqual(broken, [], 'placeholders changed');
  });
}

test('no translation carries stray letters from another alphabet', async () => {
  const lines: Array<[string, string]> = TRANSLATIONS.flatMap(([, fr, pt]): Array<[string, string]> => [['fr', fr], ['pt', pt]]);
  for (const code of MACHINE_TRANSLATED) {
    const { DICTIONARY } = await import(`../src/lib/locales/${code}.ts`);
    for (const text of Object.values(DICTIONARY) as string[]) lines.push([code, text]);
  }
  const strangers = lines.filter(([code, text]) =>
    (isRightToLeft(code as 'ar') ? /[^\p{Script=Arabic}\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u : /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u).test(text),
  );
  assert.deepEqual(strangers, []);
});

test('every listed language is known, and only Arabic reads right to left', () => {
  for (const { code } of LANGUAGES) assert.ok(isLanguageCode(code), code);
  assert.deepEqual(LANGUAGES.filter(({ code }) => isRightToLeft(code)).map(({ code }) => code), ['ar']);
  assert.equal(isLanguageCode('xx'), false);
});

test('a switched-to local language shows its words, and English where one is missing', async () => {
  await loadLanguage('kri');
  setActiveLanguage('kri');
  assert.notEqual(t('Add to cart'), 'Add to cart');
  assert.equal(t('A sentence the dictionary has never seen'), 'A sentence the dictionary has never seen');
  setActiveLanguage('en');
});

test('a position is placed in the right West African country, and nowhere far away', () => {
  assert.equal(countryAt({ lat: 8.47, lon: -13.26 }), 'SL'); // Freetown
  assert.equal(countryAt({ lat: 6.45, lon: 3.4 }), 'NG'); // Lagos
  assert.equal(countryAt({ lat: 5.56, lon: -0.2 }), 'GH'); // Accra
  assert.equal(countryAt({ lat: 14.69, lon: -17.44 }), 'SN'); // Dakar
  assert.equal(countryAt({ lat: 18.09, lon: -15.97 }), 'MR'); // Nouakchott
  assert.equal(countryAt({ lat: 51.5, lon: -0.12 }), null); // London
});

test('names fall back sensibly, and dollars are written the usual way', () => {
  assert.equal(countryName('MR', 'ar'), 'موريتانيا');
  assert.equal(countryName('SN', 'wo'), 'Sénégal');
  assert.equal(countryName('NG', 'ha'), 'Nigeria');
  assert.equal(formatMoney(25, 'USD'), '$25');
});

test('location gives the country language unless the phone is set to a local one', () => {
  assert.equal(automaticLanguage('fr'), 'fr');
});
