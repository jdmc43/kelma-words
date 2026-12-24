// The words of a text with what the learner has on them (their meanings, cards and phrases), so an app never needs the
// list of everything they know; and that list itself, a page at a time.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createWordsClient, createWordsService, loadNet, mergeWordData, emptyWordData, serviceRequest } from '../src/index.mjs'

const nets = JSON.parse(readFileSync(new URL('fixtures/nets.json', import.meta.url), 'utf8'))
const net = loadNet(nets.de)
const haus = net.lookup('Haus')[0].id
const blick = net.lookup('Blick')[0].id

function setup() {
  let clock = 1
  let data = { ...emptyWordData(), cursor: 'c1' }
  const log = []
  const requests = []
  const service = createWordsService({
    forLanguage: async (language) => (language === 'German' ? { code: 'de', net } : null),
    data: async () => data,
    changesSince: async (_who, _code, since) => {
      const from = Number(since.slice(1))
      return log.filter(({ at }) => at > from).reduce((all, { changes }) => {
        for (const [table, rows] of Object.entries(changes)) all[table] = [...(all[table] || []), ...rows]
        return all
      }, { serverTime: `c${clock}` })
    },
    sendOps: async () => ({ serverTime: `c${clock}`, results: [] })
  })
  const send = serviceRequest(service, 'learner')
  return {
    service, requests,
    request: async (method, path, body) => { requests.push(`${method} ${path.split('?')[0]}`); return send(method, path, body) },
    change(changes) { log.push({ at: ++clock, changes }); data = { ...mergeWordData(data, changes), cursor: `c${clock}` } }
  }
}

const card = (note, id, rest = {}) => ({ note, card: id, phase: 'review', scheduledDays: 5, suspended: false, lastReview: 10, ...rest })

test('a text\'s words come with the learner\'s meanings and cards; nothing else of theirs is asked for', async () => {
  const api = setup()
  api.change({
    links: [{ lemma: haus, note: 'n1' }, { lemma: blick, note: 'n2' }], cards: [card('n1', 11), card('n2', 12)],
    meanings: [{ lemma: haus, meaning: 'house' }, { lemma: blick, meaning: 'look' }]
  })
  const words = createWordsClient({ request: api.request, language: 'German', textOnly: true })
  assert.equal(await words.start(), true)
  await words.resolve(['Die Häusern dort', 'Häusern'])
  assert.deepEqual(api.requests, ['POST /user/words/resolve'], 'no list of every word')
  assert.equal(words.legacyStateOf('Häusern'), 'young')
  const entries = words.entries()
  assert.deepEqual(Object.keys(entries).sort(), ['haus', 'häusern'], 'only the text\'s words')
  assert.deepEqual({ ...entries['häusern'], description: '' }, { learnStatus: 'young', formOf: 'haus', cardId: '11', meaning: 'house', description: '' })
  assert.deepEqual(entries.haus, { learnStatus: 'young', formOf: 'haus', cardId: '11', meaning: 'house' })
  assert.deepEqual(words.partsOf('Die Häusern dort').filter((part) => part.word).map((part) => part.text), ['Die', 'Häusern', 'dort'])
})

test('after a card or a meaning changes elsewhere, only that is asked for', async () => {
  const api = setup()
  const words = createWordsClient({ request: api.request, language: 'German', textOnly: true })
  await words.start()
  await words.resolve(['Haus Blick'])
  assert.deepEqual(words.entries(), {})
  api.change({ links: [{ lemma: haus, note: 'n1' }], cards: [card('n1', 11)] })
  await words.refresh()
  assert.equal(words.entries().haus.cardId, '11')
  let shown = 0
  words.subscribe(() => { shown += 1 })
  api.change({ meanings: [{ lemma: haus, meaning: 'building' }] })
  await words.refresh()
  assert.equal(words.entries().haus.meaning, 'building')
  assert.equal(shown, 1, 'a meaning alone is news too')
  await words.refresh()
  assert.equal(shown, 1, 'nothing new: nothing drawn again')
  api.change({ links: [{ lemma: haus, note: 'n1', deleted: true }] })
  await words.refresh()
  assert.deepEqual(words.entries(), {})
  assert.deepEqual(api.requests.filter((request) => request.startsWith('POST')), ['POST /user/words/resolve'])
})

test('the learner\'s phrases are found in the text, whatever their case; others are not sent', async () => {
  const api = setup()
  api.change({
    userLemmas: [{ lemma: 'user:de:auf jeden fall', headword: 'auf jeden Fall' }, { lemma: 'user:de:guten morgen', headword: 'guten Morgen' }],
    marks: [{ lemma: 'user:de:auf jeden fall', state: 'inreview', at: 1 }, { lemma: 'user:de:guten morgen', state: 'stable', at: 1 }]
  })
  const words = createWordsClient({ request: api.request, language: 'German', textOnly: true })
  await words.resolve(['Auf jeden Fall, sagte er.', 'Auf jeden Tag.'])
  assert.deepEqual(words.entries(), { 'auf jeden fall': { learnStatus: 'learning', formOf: 'auf jeden fall', cardId: 'manual', meaning: '' } })
})

test('the compact answer says the same as the full one', async () => {
  const api = setup()
  api.change({ marks: [{ lemma: haus, state: 'stable', at: 1 }] })
  const lines = ['Das Haus, das Haus.', '', 'Ein Blick']
  const full = await api.service.resolve('learner', { language: 'German', lines })
  const compact = await api.service.resolve('learner', { language: 'German', lines, compact: true })
  assert.equal(compact.words.length, new Set(full.words.map((word) => word.text)).size)
  const again = compact.spans.flatMap((at, line) => at.flatMap((start, step) => (step % 2 ? [] : [{ line, text: lines[line].slice(start, at[step + 1]), start, end: at[step + 1] }])))
  assert.deepEqual(again, full.words.map(({ line, text, start, end }) => ({ line, text, start, end })))
  assert.deepEqual(compact.mine, full.mine)
  assert.equal(compact.cursor, 'c2')
})

test('an app that lists every state still can; the texts\' facts come beside', async () => {
  const api = setup()
  api.change({ marks: [{ lemma: haus, state: 'stable', at: 1 }], meanings: [{ lemma: haus, meaning: 'house' }] })
  const words = createWordsClient({ request: api.request, language: 'German' })
  await words.start()
  assert.equal(words.stateOfLemma(haus), 'stable')
  await words.resolve(['Haus'])
  assert.equal(words.entries().haus.meaning, 'house')
})

test('the learner\'s words a page at a time: by stage, by word or meaning, the last reviewed first', async () => {
  const api = setup()
  api.change({
    links: [{ lemma: haus, note: 'n1' }, { lemma: blick, note: 'n2' }], cards: [card('n1', 11, { lastReview: 10 }), card('n2', 12, { lastReview: 20 })],
    meanings: [{ lemma: haus, meaning: 'House' }],
    userLemmas: [{ lemma: 'user:de:moin', headword: 'Moin' }], marks: [{ lemma: 'user:de:moin', state: 'unreviewed', at: 1 }]
  })
  const list = (options) => api.service.list('learner', { language: 'German', ...options })
  const all = await list({})
  assert.deepEqual(all.words.map((row) => row.word), ['Moin', 'Blick', 'Haus'], 'new ones first')
  assert.deepEqual(all.counts, { memorizing: 2, unreviewed: 1 })
  assert.deepEqual(all.words[2], { lemma: haus, state: 'memorizing', lastReview: 10, word: 'Haus', meaning: 'House', card: '11' })
  const page = await list({ stages: ['memorizing'], offset: 1, limit: 1 })
  assert.deepEqual([page.total, page.words.map((row) => row.word)], [2, ['Haus']])
  assert.deepEqual((await list({ q: 'house' })).words.map((row) => row.word), ['Haus'])
  assert.deepEqual((await list({ q: 'MOI' })).words.map((row) => row.word), ['Moin'])
  assert.deepEqual((await list({ q: 'zzz' })), { language: 'de', counts: { memorizing: 2, unreviewed: 1 }, total: 0, words: [] })
})

test('a server answering others too gets to between a long answer\'s steps', async () => {
  let pauses = 0
  const service = createWordsService({
    forLanguage: async () => ({ code: 'de', net }), data: async () => ({ ...emptyWordData() }), changesSince: async () => ({}), sendOps: async () => ({}),
    turns: () => async () => { pauses += 1 }
  })
  await service.resolve('learner', { language: 'German', lines: ['Das Haus dort'] })
  assert.ok(pauses >= 3)
})

test('ensure asks for a word once, whether it is one or not, also when asked twice at the same moment', async () => {
  const api = setup()
  const words = createWordsClient({ request: api.request, language: 'German', textOnly: true })
  let shown = 0
  words.subscribe(() => { shown += 1 })
  await Promise.all([words.ensure(['Haus', '2026', '%']), words.ensure(['Haus', '2026']), words.ensure(['2026'])])
  await words.ensure(['2026', 'Haus'])
  assert.deepEqual(api.requests, ['POST /user/words/resolve'])
  assert.equal(shown, 1, 'an app that asks again when told of news stops there')
  await words.ensure(['Blick'])
  assert.equal(api.requests.length, 2)
})

test('ensure that failed can be asked again', async () => {
  const api = setup()
  let away = true
  const words = createWordsClient({ request: (...args) => (away ? Promise.reject(new Error('offline')) : api.request(...args)), language: 'German', textOnly: true })
  await assert.rejects(words.ensure(['Haus']))
  away = false
  await words.ensure(['Haus'])
  assert.equal(words.has('Haus'), true)
})
