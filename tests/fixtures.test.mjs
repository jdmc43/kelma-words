// The shared fixtures (tests/fixtures/*.json): the same cases the Kotlin port runs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cardStage, compareSpellings, lemmaStates, resolve, withLearner, wordKey } from '../src/index.mjs'
import { loadNet } from './helpers/nets.mjs'

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}.json`, import.meta.url), 'utf8'))

test('keys', () => {
  for (const { word, rules, key } of fixture('keys').cases) assert.equal(wordKey(word, rules), key, word)
})

test('Arabic spellings', () => {
  for (const { a, b, result } of fixture('spellings').cases) assert.equal(compareSpellings(a, b), result, `${a} / ${b}`)
})

test('card stages', () => {
  for (const { schedule, stage } of fixture('stages').cases) assert.equal(cardStage(schedule), stage, JSON.stringify(schedule))
})

test('lemma states', () => {
  for (const { name, data, expect } of fixture('states').cases) {
    const states = lemmaStates(data)
    for (const [lemma, state] of Object.entries(expect)) assert.equal(states.get(lemma)?.state ?? null, state, `${name}: ${lemma}`)
  }
})

test('resolve', () => {
  const nets = fixture('nets')
  for (const { name, net, lines, theirs, data, expect } of fixture('resolve').cases) {
    const words = resolve(lines, { net: withLearner(loadNet(nets[net]), theirs), states: lemmaStates(data) })
    assert.equal(words.length, expect.length, name)
    expect.forEach((want, index) => {
      const got = words[index]
      assert.equal(got.text, want.text, name)
      assert.equal(got.lemma, want.lemma, `${name}: ${want.text} lemma`)
      assert.equal(got.state, want.state, `${name}: ${want.text} state`)
      assert.equal(got.dot, want.dot, `${name}: ${want.text} dot`)
      if (want.sureBelow) assert.ok(got.sure < want.sureBelow, `${name}: ${want.text} sure ${got.sure}`)
    })
  }
})

test('the fixture nets as databases (nets-db, for the ports) are this version\'s: the same answers as nets.json', async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const { openNetDb } = await import('../src/netdb.mjs')
  const { loadNet: memoryNet } = await import('../src/net.mjs')
  const nets = JSON.parse(readFileSync(new URL('./fixtures/nets.json', import.meta.url), 'utf8'))
  for (const [name, json] of Object.entries(nets)) {
    if (!json?.lemmas) continue
    const db = new DatabaseSync(new URL(`./fixtures/nets-db/${name}.sqlite`, import.meta.url).pathname, { readOnly: true })
    const fromDb = openNetDb(db)
    const inMemory = memoryNet(json)
    for (const [word] of json.lemmas) assert.deepEqual(fromDb.lookup(word), inMemory.lookup(word), `${name}: ${word}`)
    for (const row of json.lemmas) for (const [form] of row[3]) assert.deepEqual(fromDb.lookup(form), inMemory.lookup(form), `${name}: ${form}`)
    db.close()
  }
})
