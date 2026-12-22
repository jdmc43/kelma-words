// A written word's key: how a net looks words up. It follows Kelma's word keys
// (known-word-keys.js, as Kelma's apps key a learner's words): lower case, NFC,
// without Arabic's optional marks; Arabic and its dialects also fold one word's
// spellings (أ إ آ ٱ → ا, ى → ي, ة → ه). Two additions for dictionary text:
// - Russian and Ukrainian: no stress marks (Wiktionary writes соба́ка, subtitles собака).
// - Every language: a typographic apostrophe is the plain one (aujourd’hui = aujourd'hui).
// - Romanian: ş and ţ with a cedilla (older fonts and most subtitles) are ș and ț.
// - Hebrew (marks): without its optional points and cantillation (כְּלָבִים = כלבים).
// - Persian and Urdu (persian): Arabic's ي ى ك as their ی ک, without the zero-width non-joiner (می‌خواهم = میخواهم).

export const ARABIC_MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E8\u06EA-\u06ED\u0640]/g
const STRESS = /[\u0300\u0301]/g
// Hebrew's points and cantillation marks (not its letters, maqaf, sof pasuq or geresh).
const HEBREW_POINTS = /[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g

export function stripArabicMarks(text) {
  return String(text ?? '').replace(ARABIC_MARKS, '')
}

export function arabicKey(word) {
  return stripArabicMarks(String(word ?? '').normalize('NFC'))
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .trim()
}

/**
 * @param {string} word
 * @param {{ arabic?: boolean, stress?: boolean }} [rules] the language's (languages.mjs)
 */
export function wordKey(word, rules = {}) {
  let text = String(word ?? '').normalize('NFC').trim().toLowerCase().replace(/[’ʼ]/g, "'")
  if (rules.stress) text = text.normalize('NFD').replace(STRESS, '').normalize('NFC')
  if (rules.romanian) text = text.replace(/ş/g, 'ș').replace(/ţ/g, 'ț')
  if (rules.marks) text = text.replace(HEBREW_POINTS, '')
  if (rules.persian) text = text.replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, '')
  text = stripArabicMarks(text)
  return rules.arabic ? arabicKey(text) : text
}

/** Russian: ё is often written е. The other key a word can be found by, or ''. */
export function alternateKey(key, rules = {}) {
  return rules.stress && key.includes('ё') ? key.replace(/ё/g, 'е') : ''
}

/** Whether a language's words are also looked up by a folded key. */
export const folds = (rules = {}) => Boolean(rules.fold || rules.darija)

/** A key without any diacritic, for text written without them (Romanian "asa" for "așa"); Darija's many spellings as one. */
export function foldKey(key, rules = {}) {
  const text = String(key || '')
  if (rules.darija) return foldDarija(text)
  return text.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC')
}

// Darija has no fixed spelling. In Arabic script the present's ka- is written كا or ك (كاتخرج, كتخرج), and "not" around the
// verb joined (ماكانعرفش). In Latin letters: x, 5 and kh; sh and ch; 9 and q; 8 and h; ou, u, w and o; i and y; short e
// written or not (katkhrej, katkhrj, katxrj); a letter doubled or not.
function foldDarija(key) {
  if (/\p{Script=Arabic}/u.test(key)) return key.replace(/^ما(?=\p{L}{3,}ش$)(.*)ش$/u, '$1').replace(/^كا(?=[نتي]\p{L}{2})/u, 'ك')
  if (!/[a-z]/.test(key)) return key
  return key.normalize('NFD').replace(/\p{M}/gu, '').replace(/^ma(?=.{3,}(?:ch|sh)$)(.*)(?:ch|sh)$/, '$1').replace(/kh|x|5/g, 'K').replace(/gh/g, 'G').replace(/sh|ch/g, 'C').replace(/9/g, 'q').replace(/8/g, 'h')
    .replace(/ou|u|w/g, 'o').replace(/y/g, 'i').replace(/[e2']/g, '').replace(/(.)\1+/g, '$1')
}
