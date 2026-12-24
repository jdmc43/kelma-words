// What the learner has on a word beside its state: their meaning, the card that teaches it, and their phrases (their own
// words of several words: "auf jeden Fall"). Found through indexes made once for their data, never by searching the rows
// again for each word: a learner has thousands of cards.
import { lineWords } from './line.mjs'
import { isGrammarLemma } from './state.mjs'

const indexes = new WeakMap()
/** make(rows), once for the same rows (a learner's tables stay the same arrays until their data changes). */
export function once(rows, name, make) {
  let kept = indexes.get(rows)
  if (!kept) indexes.set(rows, (kept = new Map()))
  if (!kept.has(name)) kept.set(name, make(rows))
  return kept.get(name)
}

const byLemma = (rows) => new Map(rows.map((row) => [row.lemma, row]))
const cardsByNote = (rows) => {
  const cards = new Map()
  for (const card of rows) if (!cards.has(card.note)) cards.set(card.note, card)
  return cards
}
const several = (text) => /\S\s+\S/.test(String(text ?? '').trim())

/** Each lemma's phrases: the learner's own words and added forms that are several words. */
function phrasesOf(own) {
  return once(own.forms, 'phrases', () => {
    const phrases = new Map()
    const add = (lemma, text) => {
      if (!several(text) || isGrammarLemma(lemma)) return
      const list = phrases.get(lemma)
      if (!list) phrases.set(lemma, [text])
      else if (!list.includes(text)) list.push(text)
    }
    for (const row of own.userLemmas) for (const text of [row.headword, ...(row.forms || [])]) add(row.lemma, text)
    for (const row of own.forms) if (row.action !== 'remove') add(row.lemma, row.form)
    return phrases
  })
}

/** A word's headword as its dictionary (or the learner) writes it. */
export function headwordOf(id, { net, own }) {
  return net.lemma?.(id)?.lemma || once(own.userLemmas, 'lemma', byLemma).get(id)?.headword || id.split(':').slice(2).join(':') || id
}

/** { word, meaning?, card?, phrases? } of a lemma of theirs (info: its lemmaStates entry). */
export function factOf(id, info, { net, own }) {
  const cards = once(own.cards, 'note', cardsByNote)
  const card = info?.notes?.map((note) => cards.get(note)).find(Boolean)
  const meaning = once(own.meanings, 'lemma', byLemma).get(id)?.meaning
  const phrases = phrasesOf(own).get(id)
  return { word: headwordOf(id, { net, own }), ...(meaning ? { meaning } : {}), ...(card ? { card: String(card.card) } : {}), ...(phrases ? { phrases } : {}) }
}

/** Finds the learner's phrases in lines: phrasesIn(words) → the lemmas of those a line's words (lineWords) have. */
export function phraseFinder({ net, own, states }) {
  const byFirst = new Map()
  for (const [lemma, phrases] of phrasesOf(own)) {
    if (!states.has(lemma)) continue
    for (const phrase of phrases) {
      const keys = lineWords(phrase, net).map((word) => net.keyOf(word.text))
      if (keys.length < 2) continue
      if (!byFirst.has(keys[0])) byFirst.set(keys[0], [])
      byFirst.get(keys[0]).push({ lemma, keys })
    }
  }
  if (!byFirst.size) return () => []
  return (words) => {
    const line = words.map((word) => net.keyOf(word.text))
    return line.flatMap((key, at) => (byFirst.get(key) || []).filter(({ keys }) => keys.every((part, step) => line[at + step] === part)).map(({ lemma }) => lemma))
  }
}
