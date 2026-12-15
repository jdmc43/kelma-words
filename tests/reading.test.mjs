import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadNet } from './helpers/nets.mjs'
import { wordKey } from '../src/keys.mjs'
import { createSegmenter } from '../src/segment.mjs'
import { romanizeText, romanizeWord, romanizeWords, romanizationCode, READING_LANGUAGES, ROMAN_LANGUAGES } from '../src/reading.mjs'
import { romanizationsOf } from '../src/romanize.mjs'

const net = (language, rules, lemmas, extra = {}) => loadNet({ format: 'kelma-lemma-net', version: 1, language, rules, tags: ['', 'traditional', 'definite'], names: [], lemmas, ...extra })

const zh = net('zh', { unspaced: true }, [
  ['我', '', 900, [], 'c'], ['们', '', 1, [], 'c'], ['我们', '', 500, [['我們', [1]]], 'c'], ['今天', '', 300, [], 'c'],
  ['去', '', 400, [], 'c'], ['哪里', '', 200, [], 'c'], ['吃饭', '', 100, [], 'c'], ['吃', '', 150, [], 'c'], ['饭', '', 90, [], 'c']
], { roman: { 我: 'wǒ', 们: 'men', 我们: 'wǒmen', 我們: 'wǒmen', 今天: 'jīntiān', 去: 'qù', 哪里: 'nǎlǐ', 吃饭: 'chīfàn', 吃: 'chī', 饭: 'fàn', 天: 'tiān' } })

test('a line without spaces is split into its likeliest words, and read word by word', () => {
  const { parts, line } = romanizeText('我们今天去哪里吃饭？', 'zh', zh)
  assert.deepEqual(parts.filter((part) => part.word).map((part) => part.text), ['我们', '今天', '去', '哪里', '吃饭'])
  assert.equal(line, 'wǒmen jīntiān qù nǎlǐ chīfàn?')
  assert.equal(romanizeWord('我們', 'zh', zh), 'wǒmen', 'a traditional spelling, by its own reading')
  assert.equal(romanizeWord('我们今天', 'zh', zh), 'wǒmen jīntiān', 'a run an app took for one word: its words\' readings')
  assert.equal(romanizeWord('iPhone', 'zh', zh), null, 'Latin already')
  const mixed = romanizeText('我用iPhone', 'zh', zh)
  assert.deepEqual(mixed.parts.map((part) => [part.text, part.word]), [['我', true], ['用', true], ['iPhone', true]])
  assert.equal(mixed.line, 'wǒ 用 iPhone', 'a character without a reading as written')
})

test('the segmenter: counted words over rare ones, an unknown katakana word whole, Thai\'s ๆ with its word', () => {
  const segment = createSegmenter([['ab', 10], ['a', 100], ['b', 100], ['abc', 0], ['จริง', 5]], (text) => wordKey(text))
  assert.deepEqual(segment('ab').map((part) => part.text), ['ab'])
  assert.deepEqual(segment('ピーター').filter((part) => part.word).map((part) => part.text), ['ピーター'])
  assert.deepEqual(segment('จริงๆ').filter((part) => part.word).map((part) => part.text), ['จริงๆ'])
  assert.deepEqual(segment('東京, Tokyo!').map((part) => [part.text, part.word]), [['東', true], ['京', true], [', ', false], ['Tokyo', true], ['!', false]])
})

test('a word that is no lemma\'s is split by as often as it is said (net.counts): さん, not さ ん', () => {
  const ja = net('ja', { unspaced: true }, [['さ', 'particle', 50000, [], 'w'], ['ん', 'particle', 130000, [], 'w']], { roman: {}, words: ['さん'], counts: { さん: 60000 } })
  assert.equal(romanizeText('ピーターさん', 'ja', ja).line, 'pītā san')
  const without = net('ja', { unspaced: true }, [['さ', 'particle', 50000, [], 'w'], ['ん', 'particle', 130000, [], 'w']], { roman: {}, words: ['さん'] })
  assert.equal(romanizeText('ピーターさん', 'ja', without).line, 'pītā sa n', 'without its count: rarer than two frequent words')
})

test('Japanese: a dictionary\'s reading for kanji, the rules for kana, the particles as said', () => {
  const ja = net('ja', { unspaced: true }, [['私', 'pron', 500, [], 'w'], ['学生', 'noun', 100, [], 'w']], { roman: { 私: 'watashi', 学生: 'gakusei' }, words: ['です', 'さん', 'こんにちは'] })
  assert.equal(romanizeText('私は学生です。', 'ja', ja).line, 'watashi wa gakusei desu.')
  assert.equal(romanizeText('ピーターさん、こんにちは。', 'ja', ja).line, 'pītā san, konnichiwa.')
  const verbs = net('ja', { unspaced: true }, [['読む', 'verb', 500, [['読み', [0]]], 'w']], { roman: { 読み: 'yomi' }, words: ['ました'], counts: { ました: 500 }, joins: ['ました'] })
  assert.equal(romanizeText('本を読みました。', 'ja', verbs).line, '本 o yomimashita.', 'an ending joined to its verb')
  assert.equal(romanizeWord('読みました', 'ja', verbs), 'yomimashita')
  const phrase = net('ja', { unspaced: true }, [['大丈夫です', 'phrase', 900, [], 'w'], ['大丈夫', 'adj', 500, [], 'w']], { roman: { 大丈夫: 'daijōbu' }, words: ['です'] })
  assert.equal(romanizeText('大丈夫ですか', 'ja', phrase).line, 'daijōbu desu ka', 'a word without a reading split into words with one')
  assert.deepEqual(phrase.segment('大丈夫ですか').filter((part) => part.word).map((part) => part.text), ['大丈夫です', 'か'], 'the words themselves: the net\'s')
})

test('Arabic: the likeliest word\'s vowelled spelling, a one-letter proclitic with it; Darija: its own Latin spelling', () => {
  const ar = net('ar', { arabic: true }, [['كتاب', 'noun', 50, [['الكِتَاب', [2]]], 'w', 'كِتَاب']])
  assert.equal(romanizeWord('كتاب', 'ar', ar), 'kitāb')
  assert.equal(romanizeWord('الكتاب', 'ar', ar), 'al-kitāb')
  assert.equal(romanizeWord('وكتاب', 'ar', ar), 'wa-kitāb')
  assert.equal(romanizeWord('قلم', 'ar', ar), null, 'unknown and without marks')
  assert.equal(romanizeWord('قَلَم', 'ar', ar), 'qalam', 'with marks: the rules')
  const ary = net('ary', { arabic: true, darija: true }, [['كلا', 'verb', 10, [['kla', [0]], ['كليت', [0]]], 'd', 'كْلَا']])
  assert.equal(romanizeWord('كلا', 'ary', ary), 'kla')
})

test('Hebrew, Persian, Urdu: keys without points and with their own letters; the reading of the likeliest word', () => {
  assert.equal(wordKey('כְּלָבִים', { marks: true }), 'כלבים')
  assert.equal(wordKey('نمي‌خواهم', { persian: true }), 'نمیخواهم')
  assert.equal(wordKey('كتاب', { persian: true }), 'کتاب')
  const he = net('he', { marks: true }, [['כלב', 'noun', 10, [['כְּלָבִים', [0]]], 'w']], { roman: { כלב: 'kélev', כלבים: 'klavím' } })
  assert.equal(romanizeWord('כְּלָבִים', 'he', he), 'klavím')
  assert.equal(romanizeText('אני כלב', 'he', he).line, 'אני kélev', 'a word without a reading as written')
  assert.equal(romanizeWord('והכלב', 'he', he), 've-ha-kélev', 'prefixes read with the word')
  assert.equal(romanizeWord('שכלבים', 'he', he), 'she-klavím')
  assert.equal(romanizeWord('אכלב', 'he', he), null, 'not a prefix')
  const fa = net('fa', { persian: true }, [['نمی', 'particle', 10, [], 'w']], { roman: { نمی: 'nemi' } })
  assert.equal(romanizeWord('نمي', 'fa', fa), 'nemi', 'Arabic\'s ي read as Persian\'s ی')
  assert.equal(romanizeText('نمي؟', 'fa', fa).line, 'nemi?')
  const zwnj = net('fa', { persian: true }, [], { roman: { نمیدونم: 'nemidunam' } })
  assert.equal(romanizeText('نمی\u200cدونم چی', 'fa', zwnj).line, 'nemidunam چی', 'a zero-width non-joiner inside a word: one word')
})

test('Thai: ๆ says its word twice', () => {
  const th = net('th', { unspaced: true }, [['จริง', 'adj', 10, [], 'w']], { roman: { จริง: 'jing' } })
  assert.equal(romanizeText('จริงๆ', 'th', th).line, 'jing-jing')
  // A run of several words ending in ๆ (a whole line asked as one word): only the last word is said twice.
  const run = net('th', { unspaced: true }, [['จริง', 'adj', 10, [], 'w'], ['มาก', 'adv', 20, [], 'w']], { roman: { จริง: 'jing', มาก: 'mâak' } })
  assert.equal(romanizeWord('มากจริงๆ', 'th', run), 'mâak jing-jing')
})

test('without a net: the rules alone', () => {
  assert.equal(romanizeText('Привет, мир!', 'ru').line, 'Privet, mir!')
  assert.equal(romanizeText('감사합니다', 'ko').line, 'gamsahamnida')
  assert.equal(romanizeWord('東京', 'ja'), null)
  assert.deepEqual(romanizeWords(['дом', 'Haus', ''], 'ru'), { дом: 'dom' })
})

test('a Kelma language\'s romanization code', () => {
  const cases = [['Chinese', 'zh'], ['Cantonese', 'yue'], ['Japanese', 'ja'], ['Korean', 'ko'], ['Classical Greek', 'grc'], ['Greek', 'el'],
    ['Hindi', 'hi'], ['Bengali', 'bn'], ['Arabic', 'ar'], ['Persian', 'fa'], ['Thai', 'th'], ['German', ''], ['ko', 'ko']]
  for (const [name, code] of cases) assert.equal(romanizationCode(name), code, name)
  assert.equal(romanizationCode('Arabic', 'Moroccan'), 'ary')
  for (const code of READING_LANGUAGES) assert.ok(ROMAN_LANGUAGES.includes(code))
})

test('a lemma romanized from its net\'s readings', () => {
  const { headword, forms } = romanizationsOf({ lemma: '我们', spelling: '我们', forms: [{ form: '我們', tags: ['traditional'] }] }, 'zh', zh)
  assert.equal(headword, 'wǒmen')
  assert.equal(forms.get('我們'), 'wǒmen')
})

test('a line\'s words: by its net where the language has no spaces, with where each is', async () => {
  const { lineWords } = await import('../src/line.mjs')
  const words = lineWords('我们今天去。', zh)
  assert.deepEqual(words.map((word) => [word.text, word.start, word.end]), [['我们', 0, 2], ['今天', 2, 4], ['去', 4, 5]])
  assert.deepEqual(lineWords('Das Haus.').map((word) => word.text), ['Das', 'Haus'])
})

test('resolving a line without spaces: its words as the net splits it', async () => {
  const { resolve } = await import('../src/resolve.mjs')
  const { withLearner } = await import('../src/resolve.mjs')
  const words = resolve(['我们今天去'], { net: withLearner(zh, {}), states: new Map() })
  assert.deepEqual(words.map((word) => [word.text, word.start, word.lemma]), [['我们', 0, 'zh:我们'], ['今天', 2, 'zh:今天'], ['去', 4, 'zh:去']])
})
