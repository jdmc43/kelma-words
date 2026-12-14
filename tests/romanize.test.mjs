import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { romanize, romanizationsOf, ROMANIZED_LANGUAGES, RULE_LANGUAGES } from '../src/romanize.mjs'

const fixture = JSON.parse(readFileSync(new URL('./fixtures/romanize.json', import.meta.url), 'utf8'))

test('romanization by fixed rules: Cyrillic, Greek, Arabic from its marks, Darija, Korean, the Indic scripts, kana…', () => {
  for (const { language, text, roman } of fixture.cases) assert.equal(romanize(text, language), roman, `${language} ${text}`)
})

test('the languages romanized by rules: the lexicon\'s, and the scripts that write their sounds', () => {
  assert.deepEqual([...ROMANIZED_LANGUAGES], ['ru', 'uk', 'el', 'ar', 'ary'])
  for (const code of ['ko', 'hi', 'mr', 'ne', 'bn', 'ta', 'te', 'grc', 'ja', 'bg', 'sr', 'mk', 'be', 'kk', 'ka', 'hy']) assert.ok(RULE_LANGUAGES.includes(code), code)
  assert.equal(romanize('', 'ru'), null)
  assert.equal(romanize('東京', 'ja'), null, 'kanji: a dictionary\'s reading, not the rules\'')
  assert.equal(romanize('は', 'ja'), 'wa', 'the particle, said wa')
  assert.equal(romanize('漢字', 'zh'), null, 'Chinese: no rules')
})

test('every language has a case in the shared fixture (the Kotlin port runs it too)', () => {
  const covered = new Set(fixture.cases.map((entry) => entry.language))
  for (const code of RULE_LANGUAGES) assert.ok(covered.has(code), code)
})

test('a lemma romanized: Darija forms take the dataset\'s Latin spelling with the same tags, the rest the rules', () => {
  const kla = {
    lemma: 'كلا', spelling: 'كْلَا',
    forms: [
      { form: 'kla', tags: ['latin'] }, { form: 'klit', tags: ['past first-person singular latin'] },
      { form: 'كليت', tags: ['past first-person singular'] }, { form: 'كلاو', tags: ['past third-person plural'] }
    ]
  }
  const { headword, forms } = romanizationsOf(kla, 'ary')
  assert.equal(headword, 'kla', 'the Latin headword')
  assert.equal(forms.get('كليت'), 'klit', 'paired by its tags')
  assert.equal(forms.get('كلاو'), 'klaw', 'by the rules')
  assert.equal(forms.has('klit'), false, 'a Latin spelling is not romanized')
  const haus = romanizationsOf({ lemma: 'Haus', forms: [{ form: 'Häuser', tags: ['plural'] }] }, 'de')
  assert.equal(haus.headword, null)
  assert.equal(haus.forms.size, 0)
  const dom = romanizationsOf({ lemma: 'дом', forms: [{ form: 'до́ма', tags: ['genitive singular'] }] }, 'ru')
  assert.deepEqual([dom.headword, dom.forms.get('до́ма')], ['dom', 'dóma'])
})
