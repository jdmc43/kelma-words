import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createWordsClient } from '../src/client.mjs'

// The Immersion API's answers, in memory.
function fakeApi() {
  const calls = []
  let states = { 'de:Haus': 'memorizing' }
  const request = async (method, path, body) => {
    calls.push(`${method} ${path.split('?')[0]}`)
    if (path.startsWith('/user/words/states')) return { enabled: true, dialect: '', states, cursor: 'c1' }
    if (path.startsWith('/user/words/resolve')) {
      return { words: body.lines.flatMap((line) => line.split(' ').map((text) => ({
        text,
        lemma: { 'Häusern': 'de:Haus', blicke: 'de:Blick', John: null }[text] ?? `de:${text}`,
        name: text === 'John',
        candidates: { 'Häusern': [{ id: 'de:Haus', confidence: 0.97 }], blicke: [{ id: 'de:Blick', confidence: 0.7 }, { id: 'de:blicken', confidence: 0.3 }], John: [] }[text] ?? [{ id: `de:${text}`, confidence: 0.97 }]
      }))) }
    }
    if (path.startsWith('/user/words/changes')) return { cursor: 'c2', states: { 'de:Haus': 'stable', 'de:blicken': 'inreview' } }
    if (path.startsWith('/user/words/explain')) {
      const word = new URLSearchParams(path.split('?')[1]).get('word')
      const notes = {
        'Häusern': [{ note: 'n1', how: 'linker', cards: [{ note: 'n1', card: 1, suspended: false }] }],
        Katze: [{ note: 'n2', how: 'import', cards: [{ note: 'n2', card: 2, suspended: true }] }]
      }[word] || []
      return { word, candidates: [{ id: `de:${word}`, state: null, notes: [] }, { id: { 'Häusern': 'de:Haus' }[word] || `de:${word}`, state: 'memorizing', notes }] }
    }
    if (path.startsWith('/user/words/ops')) return { results: [{ applied: true }], states: { 'de:Katze': 'ignored' } }
    throw new Error(path)
  }
  return { request, calls, setStates: (next) => { states = next } }
}

test('a word shows its first candidate with a state; changes and operations update it', async () => {
  const api = fakeApi()
  const words = createWordsClient({ request: api.request, language: 'German' })
  let renders = 0
  words.subscribe(() => renders++)
  assert.equal(await words.start(), true)
  await words.resolve(['John sah die Häusern', 'blicke Katze'])
  assert.equal(words.stateOf('Häusern'), 'memorizing')
  assert.equal(words.legacyStateOf('Häusern'), 'young')
  assert.equal(words.stateOf('häusern'), 'memorizing', 'found case-insensitively')
  await words.resolve(['المُفَضَّل'])
  assert.equal(words.has('المفضل'), true, 'found without its Arabic marks')
  assert.equal(words.dotOf('Katze'), true)
  assert.equal(words.dotOf('John'), false, 'names get no dot')
  assert.equal(words.stateOf('blicke'), null)

  await words.refresh()
  assert.equal(words.stateOf('Häusern'), 'stable')
  assert.equal(words.stateOf('blicke'), 'inreview', 'its second candidate became the learner\'s')
  assert.equal(words.info('blicke').lemma, 'de:blicken')
  assert.equal(words.dotOf('blicke'), false)

  words.set('de:Katze', 'unreviewed')
  assert.equal(words.stateOf('Katze'), 'unreviewed', 'shown at once')
  await words.ops([{ op: 'mark', lemma: 'de:Katze', state: 'ignored' }])
  assert.equal(words.stateOf('Katze'), 'ignored')
  assert.ok(renders >= 4)

  const before = api.calls.filter((call) => call === 'POST /user/words/resolve').length
  await words.ensure(['Fenster', 'Häusern'])
  assert.equal(api.calls.filter((call) => call === 'POST /user/words/resolve').length, before + 1, 'only the missing word is resolved, once')
  assert.equal(words.has('Fenster'), true)
})

test('a learner not on the new model yet, or an answer that doesn\'t say: the old path', async () => {
  for (const answer of [{ enabled: false, states: {} }, {}, { states: { 'de:x': 'stable' } }, null]) {
    const words = createWordsClient({ request: async () => answer, language: 'German' })
    assert.equal(await words.start(), false, JSON.stringify(answer))
    assert.equal(words.enabled, false)
  }
})

test('a word follows its cards only when its lemma has a linked card that counts', async () => {
  const api = fakeApi()
  const words = createWordsClient({ request: api.request, language: 'German' })
  await words.start()
  await words.resolve(['Häusern Katze Fenster'])
  assert.equal(await words.followsCards('Häusern'), true, 'its card\'s next review sets its color again')
  assert.equal(await words.followsCards('Katze'), false, 'a suspended card doesn\'t count')
  assert.equal(await words.followsCards('Fenster'), false, 'no card: a mark is simply its color')
  assert.ok(api.calls.includes('GET /user/words/explain'))
})
