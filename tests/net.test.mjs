import { test } from 'node:test'
import assert from 'node:assert/strict'
import { foldKey, wordKey } from '../src/keys.mjs'
import { withBase } from '../src/net.mjs'
import { loadNet } from './helpers/nets.mjs'

const net = (language, lemmas, extra = {}) => loadNet({ format: 'kelma-lemma-net', version: 1, language, rules: {}, tags: ['', 'dative plural', 'plural', 'past', 'imperative'], lemmas, ...extra })

test('word keys follow Kelma: lower case, no Arabic marks, Arabic spellings folded', () => {
  assert.equal(wordKey('Häusern'), 'häusern')
  assert.equal(wordKey('المُفَضَّلة', { arabic: true }), 'المفضله')
  assert.equal(wordKey('أنا', { arabic: true }), 'انا')
  assert.equal(wordKey('соба́ка', { stress: true }), 'собака')
  assert.equal(wordKey('aujourd’hui'), "aujourd'hui")
  assert.equal(wordKey('ştiu', { romanian: true }), 'știu')
  assert.equal(foldKey('așa'), 'asa')
})

test('a form finds its lemma with its tags; the word itself as a lemma comes first', () => {
  const de = net('de', [
    ['Haus', 'noun', 900, [['Häusern', [1]], ['Häuser', [2]]], 'w'],
    ['hausen', 'verb', 100, [['haus', [4]]], 'w']
  ])
  const [hit] = de.lookup('häusern')
  assert.equal(hit.lemma, 'Haus')
  assert.deepEqual(hit.tags, ['dative plural'])
  assert.equal(hit.confidence, 0.97)
  const both = de.lookup('Haus')
  assert.deepEqual(both.map((h) => h.lemma), ['Haus', 'hausen'])
  assert.ok(both[0].self && both[0].confidence > both[1].confidence)
  assert.deepEqual(de.formsOf('Haus').map((f) => f.form), ['Häusern', 'Häuser'])
  assert.deepEqual(de.lookup('Katze'), [])
})

test('a link’s source sets its confidence: AI below Wiktionary', () => {
  const da = net('da', [['flot', 'adj', 50, [['flotte', [2], 'a']], 'a']])
  assert.equal(da.lookup('flotte')[0].confidence, 0.9)
})

test('fallbacks: ё as е, no diacritics, Arabic clitics, a hyphenated word’s part', () => {
  const ru = loadNet({ language: 'ru', rules: { stress: true }, tags: [''], lemmas: [['ёж', 'noun', 5, [], 'w']] })
  assert.equal(ru.lookup('ёж')[0].via, '')
  const ro = loadNet({ language: 'ro', rules: { romanian: true, fold: true }, tags: [''], lemmas: [['așa', 'adv', 5, [], 'w'], ['avea', 'verb', 5, [['a', [0]]], 'w'], ['se', 'pron', 5, [], 'w']] })
  assert.equal(ro.lookup('asa')[0].lemma, 'așa')
  assert.equal(ro.lookup('asa')[0].via, 'folded')
  assert.ok(ro.lookup('asa')[0].confidence < 0.97)
  const ar = loadNet({ language: 'ar', rules: { arabic: true }, tags: [''], lemmas: [['كتاب', 'noun', 5, [], 'w']] })
  const [clitic] = ar.lookup('والكتاب')
  assert.equal(clitic.lemma, 'كتاب')
  assert.equal(clitic.via, 'clitics')
})

test('a dialect falls back on its base language, with less confidence', () => {
  const ary = loadNet({ language: 'ary', base: { language: 'ar', confidence: 0.6 }, rules: { arabic: true }, tags: ['', 'past'], lemmas: [['شرب', 'verb', 50, [['شربت', [1], 'ad']], 'ad']] })
  const ar = loadNet({ language: 'ar', rules: { arabic: true }, tags: [''], lemmas: [['سيارة', 'noun', 50, [['سيارات', [0]]], 'w'], ['شرب', 'verb', 50, [], 'w']] })
  const lexicon = withBase(ary, ar)
  const own = lexicon.lookup('شربت')
  assert.equal(own[0].from, 'ary')
  assert.equal(own.length, 1)
  const [fallback] = lexicon.lookup('سيارات')
  assert.equal(fallback.lemma, 'سيارة')
  assert.equal(fallback.from, 'ar')
  assert.equal(fallback.confidence, Math.round(0.97 * 0.6 * 100) / 100)
  assert.equal(lexicon.lemmaOf('nothing'), '')
})



test('Arabic spellings: marks and hamza tell words apart; the last letter’s vowels don’t', async () => {
  const { compareSpellings } = await import('../src/arabic-spelling.mjs')
  assert.equal(compareSpellings('عَلِمَ', 'عَلَّمَ'), 'conflict')
  assert.equal(compareSpellings('أَنْ', 'أَنَّ'), 'conflict')
  assert.equal(compareSpellings('إن', 'أَنْ'), 'conflict')
  assert.equal(compareSpellings('كِتَابٌ', 'كِتَاب'), 'exact')
  assert.equal(compareSpellings('شرب', 'شَرِبَ'), 'plain')
  assert.equal(compareSpellings('شَرَّبَ', 'شرّب'), 'compatible')
  assert.equal(compareSpellings('كتب', 'شرب'), 'different')
})

test('Arabic homographs are separate lemmas; an annotated word picks its own', () => {
  const ar = loadNet({
    language: 'ar', rules: { arabic: true }, tags: ['', 'past'],
    lemmas: [
      ['علم', 'verb', 60, [['عَلِمْتُ', [1]]], 'w', 'عَلِمَ'],
      ['علم', 'verb', 40, [['عَلَّمْتُ', [1]]], 'w', 'عَلَّمَ'],
      ['علم', 'noun', 30, [['عُلُوم', [0]]], 'w', 'عِلْم']
    ]
  })
  const plain = ar.lookup('علم')
  assert.equal(plain.length, 3)
  assert.ok(plain.every((hit) => hit.marks === 'plain' && hit.confidence < 0.6))
  const [teach] = ar.lookup('عَلَّمَ')
  assert.equal(teach.lemmaSpelling, 'عَلَّمَ')
  assert.equal(teach.marks, 'exact')
  assert.equal(teach.confidence, 0.97)
  assert.equal(ar.lookup('عَلَّمَ').length, 1)
  assert.equal(ar.lookup('عِلْمٌ')[0].lemmaSpelling, 'عِلْم')
  assert.equal(ar.lookup('عَلَّمْتُ')[0].lemmaSpelling, 'عَلَّمَ')
  assert.deepEqual(ar.sameWord('عَلِمَ', 'عَلَّمَ').same, false)
  assert.deepEqual(ar.sameWord('عِلْمٌ', 'عِلْم').same, true)
  const plainVsMarked = ar.sameWord('علم', 'عَلَّمَ')
  assert.equal(plainVsMarked.same, 'maybe')
  assert.ok(plainVsMarked.confidence > 0 && plainVsMarked.confidence < 0.95)
  assert.equal(ar.sameWord('علم', 'كتب').same, false)
})
