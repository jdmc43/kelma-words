// The words worked out by the app itself (the extension without Kelma): its own tables (the same
// operations as KelmaSync's), the shared service, and @kelma/words' client over it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import {
  operationError, applyOperation, emptyTables, tablesData, createWordTables, createWordsService, serviceRequest, createLexicon, NET_MEMORY_FACTOR, openNetDb, writeNetDb,
  createWordsClient, loadNet, lexiconCode, netUrl, releaseNetUrl, mergeWordData
} from '../src/index.mjs'

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}.json`, import.meta.url), 'utf8'))
const nets = fixture('nets')

test('operations (the shared fixture: KelmaSync applies them the same)', () => {
  for (const { name, ops, applied, expect } of fixture('ops').cases) {
    const tables = emptyTables()
    let clock = 0
    assert.deepEqual(ops.map((op) => applyOperation(tables, op, ++clock)), applied, name)
    const live = tablesData(tables)
    for (const [table, rows] of Object.entries(expect)) assert.deepEqual(live[table], rows, `${name}: ${table}`)
  }
})

test('operations KelmaSync would refuse are refused (the same rules)', async () => {
  assert.equal(operationError({ op: 'mark', lemma: 'de:Haus', state: 'stable', at: 1 }), '')
  assert.match(operationError({ op: 'mark', lemma: 'de:Haus', state: 'known', at: 1 }), /state/)
  assert.match(operationError({ op: 'link', lemma: 'de:Haus', note: 'n', how: 'card', at: 1 }), /how/)
  assert.match(operationError({ op: 'addLemma', lemma: 'de:geil', headword: 'geil' }), /user:/)
  assert.match(operationError({ op: 'setMeaning', lemma: 'de:Haus', meaning: 'x', source: 'ai' }), /source/)
  assert.match(operationError({ op: 'mark', lemma: ' ', state: 'stable', at: 1 }), /lemma/)
  assert.match(operationError({ op: 'explode', lemma: 'de:Haus' }), /unknown/)
  // KelmaSync's limits count UTF-8 bytes: 150 Arabic letters fit (300 bytes), 151 don't.
  assert.equal(operationError({ op: 'addForm', lemma: 'ar:كتب', form: 'ب'.repeat(150) }), '')
  assert.match(operationError({ op: 'addForm', lemma: 'ar:كتب', form: 'ب'.repeat(151) }), /form/)
  const setup = localSetup()
  const answer = await setup.request('POST', '/user/words/ops', { language: 'German', operations: [{ id: 'bad', op: 'mark', lemma: 'de:Haus', state: 'known', at: 1 }] })
  assert.deepEqual(answer.results, [{ id: 'bad', applied: false, error: 'mark needs a state and at' }])
})

test('lexicon codes and where nets are', () => {
  assert.equal(lexiconCode('German'), 'de')
  assert.equal(lexiconCode('Spanish (Mexico)'), 'es')
  assert.equal(lexiconCode('Arabic', 'Moroccan'), 'ary')
  assert.equal(lexiconCode('Darija'), 'ary')
  assert.equal(lexiconCode('ar', 'Darija'), 'ary')
  assert.equal(lexiconCode('Arabic'), 'ar')
  assert.equal(lexiconCode('de'), 'de')
  assert.equal(lexiconCode('Turkish'), '')
  assert.equal(netUrl('de', 'v1'), 'https://cdn.jsdelivr.net/gh/jdmc43/kelma-lexicon@nets-v1/de.json.gz')
  assert.equal(releaseNetUrl('de', 'v1'), 'https://github.com/jdmc43/kelma-lexicon/releases/download/v1/de.json.gz')
})

// A lexicon over the fixture nets (gzipped, as the CDN serves them); counts the downloads.
function fixtureLexicon() {
  const downloads = []
  const byCode = { de: nets.de || Object.values(nets)[0] }
  const lexicon = createLexicon({
    version: 'test',
    bytesOf: async (code) => {
      downloads.push(code)
      if (!byCode[code]) throw new Error(`no net ${code}`)
      return gzipSync(JSON.stringify(byCode[code]))
    }
  })
  return { lexicon, downloads }
}

test('the lexicon: a net downloaded once (gunzipped by the platform), none for a language without one', async () => {
  const { lexicon, downloads } = fixtureLexicon()
  const [a, b] = await Promise.all([lexicon.forLanguage('German'), lexicon.forLanguage('German')])
  assert.equal(a.code, 'de')
  assert.equal(a.net, b.net)
  assert.deepEqual(downloads, ['de'])
  assert.ok(a.net.lookup('Häusern').length || a.net.lookup('Haus').length)
  assert.equal(await lexicon.forLanguage('Turkish'), null)
  assert.equal(lexicon.has('Turkish'), false)
  await assert.rejects(lexicon.forLanguage('French'))
  await assert.rejects(lexicon.forLanguage('French'), 'a failed download is tried again')
  assert.deepEqual(downloads, ['de', 'fr', 'fr'])
})

// The extension without Kelma: tables in "storage", cards from "KelmaConnect".
function localSetup({ cards = [], fieldLinks = [] } = {}) {
  const storage = new Map()
  const state = { cards, fieldLinks, saves: 0 }
  let time = 1_000
  const tables = createWordTables({
    load: async (code) => storage.get(code) || null,
    save: async (code, stored) => { state.saves++; storage.set(code, JSON.parse(JSON.stringify(stored))) },
    cards: async () => state.cards,
    links: async () => state.fieldLinks,
    now: () => time
  })
  const { lexicon } = fixtureLexicon()
  const service = createWordsService({ forLanguage: lexicon.forLanguage, ...tables.serviceParts(), version: 'test' })
  const request = serviceRequest(service, null)
  return { storage, state, tables, service, request, advance: (ms) => { time += ms } }
}

test('the client over the local service: marks, links to cards, a review after a mark, changes', async () => {
  const net = loadNet(nets.de || Object.values(nets)[0])
  const someWord = (net.formsOf?.('Haus') || [])[0]?.form || 'Haus'
  const setup = localSetup()
  const words = createWordsClient({ request: setup.request, language: 'German' })
  assert.equal(await words.start(), true, 'a language with a net: on')
  await words.resolve(['Das Haus ist alt', someWord])
  assert.equal(words.stateOf('Haus'), null)
  assert.equal(words.dotOf('Haus'), true)

  // A mark (the learner pressed 4): saved in storage, the word and its forms show it.
  const lemma = words.info('Haus').lemma
  await words.ops([{ id: 'a', op: 'mark', lemma, state: 'stable', at: 5_000 }])
  assert.equal(words.stateOf('Haus'), 'stable')
  assert.equal(words.stateOf(someWord), 'stable')
  assert.equal(setup.storage.get('de').tables.marks[lemma].state, 'stable')

  // A card made for it (linked), reviewed later than the mark: the card's stage wins after a refresh.
  setup.advance(10)
  await words.ops([{ id: 'b', op: 'link', lemma, note: '77', how: 'card-maker', at: 6_000 }])
  setup.state.cards = [{ note: '77', card: 1, phase: 'learning', scheduledDays: 0, suspended: false, lastReview: 7_000 }]
  await words.refresh()
  assert.equal(words.stateOf('Haus'), 'inreview', 'the review is newer than the mark')

  // Suspended: it doesn't count (the mark again).
  setup.state.cards = [{ ...setup.state.cards[0], suspended: true }]
  await words.refresh()
  assert.equal(words.stateOf('Haus'), 'stable')

  // The card deleted in Kelma Review: its lemma is reported, the mark stands.
  setup.state.cards = []
  const before = words.cursor
  await words.refresh()
  assert.notEqual(words.cursor, before)
  assert.equal(words.stateOf('Haus'), 'stable')
})

test('a card field\'s word (KelmaConnect, AnkiConnect) links without being stored; changes follow it', async () => {
  const setup = localSetup()
  const words = createWordsClient({ request: setup.request, language: 'German' })
  await words.start()
  await words.resolve(['Haus'])
  const lemma = words.info('Haus').lemma
  setup.state.fieldLinks = [{ lemma, note: '9' }]
  setup.state.cards = [{ note: '9', card: 3, phase: 'review', scheduledDays: 40, suspended: false, lastReview: 100 }]
  await words.refresh()
  assert.equal(words.stateOf('Haus'), 'stable')
  assert.equal(Object.keys(setup.storage.get('de')?.tables?.links || {}).length, 0, 'not stored')
  setup.state.fieldLinks = []
  await words.refresh()
  assert.equal(words.stateOf('Haus'), null, 'the field changed: no longer linked')
})

test('a card field\'s word the lexicon lacks: its own lemma (not stored), with the card\'s state', async () => {
  const setup = localSetup()
  const words = createWordsClient({ request: setup.request, language: 'German' })
  await words.start()
  await words.resolve(['moin'])
  assert.equal(words.info('moin').lemma, null)
  setup.state.fieldLinks = [{ lemma: 'user:de:moin', note: '5', headword: 'moin' }]
  setup.state.cards = [{ note: '5', card: 8, phase: 'review', scheduledDays: 3, suspended: false, lastReview: 10 }]
  await words.refresh()
  assert.equal(words.info('moin').lemma, 'user:de:moin', 'resolved again: the own lemma is a candidate')
  assert.equal(words.stateOf('moin'), 'memorizing')
  assert.equal(Object.keys(setup.storage.get('de')?.tables?.userLemmas || {}).length, 0, 'not stored')
})

test('a note just linked: its cards read at once (not the ones read a moment ago)', async () => {
  let rows = []
  const tables = createWordTables({ load: async () => null, save: async () => {}, cards: async () => rows, now: () => 1 })
  await tables.data('de')
  rows = [{ note: '42', card: 1, phase: 'new', scheduledDays: 0, suspended: false }]
  await tables.sendOps([{ id: '1', language: 'de', op: 'link', lemma: 'de:Haus', note: '42', how: 'card-maker', at: 1 }])
  assert.equal((await tables.data('de')).cards.length, 1)
})

test('the cards asked for: the notes the stored links point to', async () => {
  const setup = localSetup()
  const asked = []
  const tables = createWordTables({ load: async () => null, save: async () => {}, cards: async (code, notes) => { asked.push(notes); return [] } })
  await tables.sendOps([{ id: '1', language: 'de', op: 'link', lemma: 'de:Haus', note: '42', how: 'card-maker', at: 1 }])
  await tables.data('de')
  assert.deepEqual(asked.at(-1), ['42'])
  void setup
})

test('the learner\'s own word and corrections: the client resolves again', async () => {
  const setup = localSetup()
  const words = createWordsClient({ request: setup.request, language: 'German' })
  await words.start()
  await words.resolve(['geil gehste'])
  assert.equal(words.info('geil').candidates.length, 0)
  // Another view (the inspector) adds the learner's own lemma and a form, through the same service.
  await setup.request('POST', '/user/words/ops', { language: 'German', operations: [
    { id: 'l', op: 'addLemma', lemma: 'user:de:geil', headword: 'geil' },
    { id: 'm', op: 'mark', lemma: 'user:de:geil', state: 'memorizing', at: 1 }
  ] })
  await words.refresh()
  assert.equal(words.info('geil').lemma, 'user:de:geil')
  assert.equal(words.stateOf('geil'), 'memorizing')
  assert.equal(words.dotOf('geil'), false)
})

test('a language without a net: off (the app keeps its old path)', async () => {
  const setup = localSetup()
  const words = createWordsClient({ request: setup.request, language: 'Turkish' })
  assert.equal(await words.start(), false)
})

test('stored tables are read back (the panel opened again)', async () => {
  const setup = localSetup()
  await setup.request('POST', '/user/words/ops', { language: 'German', operations: [{ id: 'x', op: 'mark', lemma: 'de:Haus', state: 'ignored', at: 1 }] })
  setup.tables.close()
  const words = createWordsClient({ request: setup.request, language: 'German' })
  await words.start()
  assert.equal(words.stateOfLemma('de:Haus'), 'ignored')
  const changes = await setup.tables.changesSince('de', '0')
  assert.equal(changes.marks.length, 1)
  assert.deepEqual(mergeWordData({ marks: [] }, changes).marks.map((row) => row.lemma), ['de:Haus'])
})

test('the lexicon with a memory budget: the nets used longest ago are let go, and loaded again when needed', async () => {
  const requested = []
  const netOf = (code) => ({ language: code, rules: {}, tags: [''], lemmas: [[`${code}word`, 'noun', 5, [[`${code}words`, [0]]], 'w']] })
  const size = (code) => JSON.stringify(netOf(code)).length * NET_MEMORY_FACTOR
  const lexicon = createLexicon({
    version: 'test',
    // Room for two nets of this size.
    budget: size('de') * 2.5,
    bytesOf: async (code) => {
      requested.push(code)
      return gzipSync(JSON.stringify(netOf(code)))
    }
  })
  const german = await lexicon.forCode('de')
  await lexicon.forCode('fr')
  await lexicon.forCode('de')
  assert.deepEqual(lexicon.loadedCodes(), ['fr', 'de'], 'the most recently used last')
  await lexicon.forCode('es')
  assert.deepEqual(lexicon.loadedCodes(), ['de', 'es'], 'French, used longest ago, is let go')
  assert.equal(await lexicon.forCode('de'), german, 'German stayed')
  assert.ok((await lexicon.forCode('fr')).lookup('frwords').length, 'French loaded again')
  assert.deepEqual(requested, ['de', 'fr', 'es', 'fr'])
  // A dialect and its base are both kept while one is in use, even past the budget.
  const darija = await lexicon.forCode('ary')
  assert.ok(darija.lookup('arwords').length, 'the base behind the dialect')
  assert.deepEqual(lexicon.loadedCodes(), ['ary', 'ar'])
})

test('the lexicon over nets in databases (openNet): each opened once, with a dialect\'s base behind it', async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const opened = []
  const json = (code) => ({ language: code, rules: {}, tags: ['', 'plural'], lemmas: [[`${code}word`, 'noun', 5, [[`${code}words`, [1]]], 'w']] })
  const lexicon = createLexicon({
    version: 'test',
    openNet: async (code) => {
      opened.push(code)
      const db = new DatabaseSync(':memory:')
      writeNetDb(json(code), db)
      return openNetDb(db)
    }
  })
  const [a, b] = await Promise.all([lexicon.forCode('de'), lexicon.forCode('de')])
  assert.equal(a, b)
  assert.deepEqual(a.lookup('dewords')[0].tags, ['plural'])
  const darija = await lexicon.forCode('ary')
  assert.ok(darija.lookup('arwords').length, 'the base behind the dialect')
  assert.deepEqual(opened, ['de', 'ary', 'ar'])
})

test('the lexicon\'s romanizer: rules alone where they read the script, with the net where they need one', async () => {
  const requested = []
  const lexicon = createLexicon({
    version: 'test',
    bytesOf: async (code) => {
      requested.push(code)
      return gzipSync(JSON.stringify({ language: code, rules: { unspaced: true }, tags: [''], lemmas: [['我们', '', 5, [], 'c']], roman: { 我们: 'wǒmen' } }))
    }
  })
  const korean = await lexicon.romanizer('Korean')
  assert.equal(korean.word('서울'), 'seoul')
  assert.deepEqual(requested, [], 'Korean: no net')
  const chinese = await lexicon.romanizer('Chinese')
  assert.equal(chinese.word('我们'), 'wǒmen')
  assert.deepEqual(chinese.words(['我们', 'x']), { 我们: 'wǒmen' })
  assert.equal(chinese.text('我们！').line, 'wǒmen!')
  assert.deepEqual(requested, ['zh'])
  assert.equal(await lexicon.romanizer('German'), null)
})

test('a resolved line\'s parts: its words as the API split them (a language written without spaces)', async () => {
  const lines = []
  const request = async (method, path, body) => {
    if (path.startsWith('/user/words/states')) return { enabled: true, states: {} }
    lines.push(...body.lines)
    return { words: [
      { line: 0, text: '我们', start: 0, end: 2, lemma: 'zh:我们', candidates: [] },
      { line: 0, text: '今天', start: 2, end: 4, lemma: 'zh:今天', candidates: [] },
      { line: 1, text: 'Haus', start: 4, end: 8, lemma: 'de:Haus', candidates: [] }
    ] }
  }
  const words = createWordsClient({ request, language: 'Chinese' })
  await words.start()
  await words.resolve(['我们今天！', 'Das Haus'])
  assert.deepEqual(words.partsOf('我们今天！'), [{ text: '我们', word: true }, { text: '今天', word: true }, { text: '！', word: false }])
  assert.deepEqual(words.partsOf('Das Haus'), [{ text: 'Das ', word: false }, { text: 'Haus', word: true }])
  assert.equal(words.partsOf('not resolved'), null)
  assert.equal(words.has('我们'), true)
})
