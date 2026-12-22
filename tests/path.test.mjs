import assert from 'node:assert/strict'
import test from 'node:test'
import { courseGuid, grammarLemma, grammarOf, knownGrammar, loadCourse, loadNet, pathKind, planCard, readySentences } from '../src/index.mjs'

const TAGS = ['', 'first-person present singular', 'present singular third-person', 'imperative second-person singular', 'first-person imperfect singular', 'imperfect singular third-person', 'plural', 'infinitive', 'present second-person singular subjunctive']
const net = loadNet({
  language: 'es', rules: {}, tags: TAGS, names: ['tom'],
  lemmas: [
    ['el', 'article', 900, [['la', []]], 'w'], ['querer', 'verb', 500, [['quiero', [1]], ['quiere', [2]]], 'w'], ['que', 'conj', 800, [], 'w'],
    ['hablar', 'verb', 300, [['hablar', [7]], ['hablo', [1]], ['habla', [2, 3]], ['hablaba', [4, 5]], ['hables', [8]]], 'w'],
    ['casa', 'noun', 200, [['casas', [6]]], 'w'], ['yo', 'pron', 700, [], 'w'], ['nuevo', 'adj', 100, [], 'w'], ['ver', 'verb', 400, [['veo', [1]]], 'w'], ['tom', 'noun', 5, [], 'w']
  ]
})
const cell = (id, t, name, n) => ({ id: `es:g:${id}`, title: id, front: id, back: `${id}!`, cell: name, match: [{ t, ...(n ? { n } : {}), p: ['verb'] }] })
const course = loadCourse({
  format: 'kelma-course', version: 1, language: 'es', pronouns: { yo: '1sg' },
  grammar: [
    { id: 'es:g:gender', title: 'The', front: 'the', back: 'el, la', match: [{ w: ['el', 'la'] }] },
    cell('present-1sg', ['present', 'first-person'], '1sg', ['subjunctive']), cell('present-3sg', ['present', 'third-person'], '3sg'),
    { id: 'es:g:want', title: 'Want to', front: 'want', back: 'querer', match: [{ s: [{ l: ['es:querer'] }, { t: ['infinitive'] }], g: 0 }] },
    cell('imperfect-1sg', ['imperfect', 'first-person'], '1sg'), cell('imperfect-3sg', ['imperfect', 'third-person'], '3sg'),
    cell('imperative', ['imperative'], 'imperative'), cell('subjunctive-2sg', ['subjunctive'], '2sg')
  ],
  lemmas: ['es:querer', 'es:hablar', 'es:casa', 'es:ver'],
  meanings: [['es:hablar', 'to speak'], ['es:querer', 'to want'], ['es:casa', 'house']],
  sentences: [[1, 'Quiero hablar.', 'I want to speak.', [0, 1], [1, 3], ''], [2, 'Veo la casa.', 'I see the house.', [3, 2], [0, 1], '']]
})
const ids = (text) => grammarOf(text, { net, course }).map((point) => point.id.slice(5))
const states = (entries) => new Map(Object.entries(entries).map(([id, state]) => [id, { state }]))

test('a form that can be several persons is the one the pronoun names, else the third', () => {
  assert.deepEqual(ids('Yo hablaba.'), ['imperfect-1sg'])
  assert.deepEqual(ids('Hablaba.'), ['imperfect-3sg'])
  assert.deepEqual(ids('Habla.'), ['present-3sg'])
  assert.equal(grammarOf('Habla.', { net, course })[0].sure, false)
  assert.deepEqual(ids('Quiero hablar.'), ['present-1sg', 'want'])
  assert.deepEqual(ids('Quiero la casa.'), ['gender', 'present-1sg'])
})

test('a word goes to Vocabulary with its article, a sentence to Sentences', () => {
  assert.equal(pathKind('hablo', net), 'word')
  assert.equal(pathKind('la casa', net), 'word')
  assert.equal(pathKind('Quiero hablar', net), 'sentence')
  assert.equal(pathKind('¿La casa?', net), 'sentence')
})

test('an inflected word brings the grammar of its form, not itself', () => {
  const plan = planCard({ text: 'hablo' }, { net, course, states: new Map(), notes: new Map() })
  assert.equal(plan.deck, 'Vocabulary')
  assert.deepEqual(plan.lemmas, ['es:hablar'])
  assert.deepEqual(plan.add.map((card) => [card.id, card.deck]), [['es:g:present-1sg', 'Grammar']])
  assert.deepEqual(plan.needs, [courseGuid('es:g:present-1sg')])
})

test('a sentence brings its unknown words and grammar, grammar first; articles are the grammar point’s', () => {
  const plan = planCard({ text: 'Quiero la casa.' }, { net, course, states: new Map(), notes: new Map() })
  assert.equal(plan.deck, 'Sentences')
  assert.deepEqual(plan.add.map((card) => card.id), ['es:g:gender', 'es:g:present-1sg', 'es:querer', 'es:casa'])
  assert.equal(plan.add.at(-1).back, 'house')
  assert.equal(plan.ask, false)
})

test('what the learner has isn’t added: its card is needed, or nothing when it is learned', () => {
  const plan = planCard({ text: 'Quiero la casa.' }, {
    net, course,
    states: states({ 'es:querer': 'inreview', 'es:casa': 'stable', [grammarLemma('es:g:gender')]: 'stable', [grammarLemma('es:g:present-1sg')]: 'memorizing' }),
    notes: new Map([['es:querer', 'note-1'], ['es:casa', 'note-2'], [grammarLemma('es:g:present-1sg'), courseGuid('es:g:present-1sg')]])
  })
  assert.deepEqual(plan.add, [])
  assert.deepEqual(plan.needs, [courseGuid('es:g:present-1sg'), 'note-1'])
})

test('names aren’t words to learn; more than five cards ask first', () => {
  const plan = planCard({ text: 'Tom, quiero que hables y veo la casa.' }, { net, course, states: new Map(), notes: new Map() })
  assert.ok(!plan.lemmas.includes('es:tom'))
  assert.ok(plan.add.length > 5 && plan.ask)
})

test('sentences the learner is ready for have at most one new thing', () => {
  const known = states({ 'es:querer': 'stable', [grammarLemma('es:g:present-1sg')]: 'stable', [grammarLemma('es:g:want')]: 'inreview' })
  assert.deepEqual(readySentences({ course, states: known }).map((sentence) => [sentence.id, sentence.missing]), [[1, ['es:hablar']]])
  assert.deepEqual(readySentences({ course, states: known, fresh: 0 }), [])
})

test('grammar met in three known cards is known', () => {
  assert.deepEqual(knownGrammar(['Quiero.', 'Veo.', 'Hablo.', 'Habla.'], { net, course }), ['es:g:present-1sg'])
})

test('real sentences of six languages, as Kelma Review’s port answers them (tests/fixtures/course.json)', async () => {
  const { readFileSync } = await import('node:fs')
  const { lemmasOf, lineWords, withBase } = await import('../src/index.mjs')
  const cases = JSON.parse(readFileSync(new URL('./fixtures/course.json', import.meta.url), 'utf8'))
  const nets = new Map()
  const netFor = (language) => {
    if (!nets.has(language)) {
      const own = loadNet(structuredClone(cases.nets[language]))
      nets.set(language, own.base ? withBase(own, loadNet(structuredClone(cases.nets[own.base.language]))) : own)
    }
    return nets.get(language)
  }
  const courseOf = (language) => loadCourse(structuredClone(cases.courses[language]))
  const as = (value) => JSON.parse(JSON.stringify(value))
  for (const { language, text, expected } of cases.grammar) assert.deepEqual(as(grammarOf(text, { net: netFor(language), course: courseOf(language) })), expected, text)
  for (const { language, text, expected } of cases.lemmas) assert.deepEqual(lemmasOf(text, netFor(language)), expected, text)
  for (const { language, text, expected } of cases.segments) assert.deepEqual(lineWords(text, netFor(language)), expected, text)
  for (const { language, text, states: known, notes, expected } of cases.plans) {
    assert.deepEqual(as(planCard({ text }, { net: netFor(language), course: courseOf(language), states: states(known), notes: new Map(Object.entries(notes)) })), expected, text)
  }
})

test('a grammar point is no word: not listed, not counted, its title not looked up', async () => {
  const { emptyWordData, isGrammarLemma, withLearner, wordStates } = await import('../src/index.mjs')
  const point = grammarLemma('es:g:plural')
  const data = { ...emptyWordData(), marks: [{ lemma: 'es:casa', state: 'stable', at: 1 }, { lemma: point, state: 'stable', at: 1 }], userLemmas: [{ lemma: point, headword: 'Plural', pos: 'grammar', forms: [] }, { lemma: 'user:es:guay', headword: 'guay', pos: 'adj', forms: [] }] }
  assert.ok(isGrammarLemma(point) && !isGrammarLemma('user:es:guay') && !isGrammarLemma('es:g'))
  assert.deepEqual([...wordStates(data).keys()], ['es:casa'])
  const theirs = withLearner(net, data)
  assert.deepEqual(theirs.lookup('Plural'), [])
  assert.equal(theirs.lookup('guay')[0].id, 'user:es:guay')
})
