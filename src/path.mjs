// A learning path: a language's Grammar, Vocabulary and Sentences decks, and what a new card needs before it. Adding a
// word or a sentence brings the grammar points and the words it uses that the learner hasn't, as cards of their own to
// learn first (Kelma's card prerequisites).
//
//   planCard({ text: 'Quiero que hables.', meaning: 'I want you to speak.' }, { net, course, states, notes })
//   → { deck: 'Sentences', add: [{ id: 'es:g:subjunctive-2sg', deck: 'Grammar', … }], needs: [guid, …], ask: false }
//
// A grammar point is kept as one of the learner's own words (pos: grammar), so its state, its card's link and "I know
// this" are the words' (KelmaSync /v2/words): grammarLemma(id).
import { grammarOf, likeliest } from './course.mjs'
import { lineWords } from './line.mjs'
import { romanizeWord } from './reading.mjs'

export const PATH_DECKS = { grammar: 'Grammar', word: 'Vocabulary', sentence: 'Sentences' }
/** Cards added without asking; more are the learner's choice. */
export const PATH_ADDS = 5
/** Texts a grammar point must be in, among cards the learner knows, to count as known. */
export const KNOWN_IN_TEXTS = 3

/** The word id a grammar point is kept under. */
export const grammarLemma = (id) => `user:${id}`
/** The note a course's card always gets, on every device: added twice, it is one card. */
export const courseGuid = (id) => `kelma:${id}`

// Known without a card, or by one learned for good: nothing to learn first.
const LEARNED = new Set(['stable', 'ignored'])
const ARTICLES = new Set(['article', 'det'])

/** Whether a text is one word (with its article, das Haus, or as a verb, to speak): a word card, else a sentence. */
export function pathKind(text, net) {
  const words = lineWords(text, net)
  if (words.length <= 1) return 'word'
  if (words.length > 2) return 'sentence'
  const first = net.lookup(words[0].text)[0]
  return first && first.pos.split(' ').some((pos) => ARTICLES.has(pos)) && !/[.!?。！？؟]\s*$/u.test(text) ? 'word' : 'sentence'
}

/**
 * @param {{ text: string, meaning?: string }} card what the learner adds
 * @param {object} learner
 * @param {object} learner.net the language's net (withLearner)
 * @param {object} learner.course loadCourse(…)
 * @param {Map<string, { state: string }>} learner.states lemmaStates(…), grammar points under grammarLemma(id)
 * @param {Map<string, string>} learner.notes word id → the note of a card that teaches it
 * @returns {{ kind: string, deck: string, lemmas: string[], grammar: string[], add: object[], needs: string[], ask: boolean }}
 *   add: cards to make first, the most basic first ({ id, kind, deck, guid, front, back }, a word in another script with roman; back '' when the course has no
 *   meaning); needs: the notes to be learned before this one, those in add included; ask: more than PATH_ADDS
 */
export function planCard({ text }, { net, course, states, notes }, kind = pathKind(text, net)) {
  const words = lineWords(text, net)
  const points = grammarOf(text, { net, course })
  const taught = new Set(points.flatMap((point) => point.taught))
  const lemmas = []
  words.forEach((word, at) => {
    if (taught.has(at) && kind === 'sentence') return
    const candidates = net.lookup(word.text)
    // The learner's own candidate when they have one (a word that can be several), else the likeliest.
    const hit = candidates.find((candidate) => states.has(candidate.id)) || likeliest(word.text, net)
    if (!hit || (net.isName?.(word.text) && !states.has(hit.id)) || lemmas.some((lemma) => lemma.id === hit.id)) return
    lemmas.push(hit)
  })
  const add = []
  const needs = []
  const require = (id, stateId, make) => {
    if (LEARNED.has(states.get(stateId)?.state)) return
    const note = notes.get(stateId)
    if (note) needs.push(note)
    // (Marked in progress without a card: the learner is on it elsewhere.)
    else if (!states.has(stateId)) add.push({ id, guid: courseGuid(id), ...make() })
  }
  for (const { id } of points) {
    const point = course.point(id)
    require(id, grammarLemma(id), () => ({ kind: 'grammar', deck: PATH_DECKS.grammar, title: point.title, front: point.front, back: point.back }))
  }
  // A word card teaches its word itself.
  if (kind === 'sentence') {
    for (const hit of [...lemmas].sort((a, b) => b.count - a.count)) {
      const front = net.lemma(hit.id)?.spelling || hit.lemma
      require(hit.id, hit.id, () => ({ kind: 'word', deck: PATH_DECKS.word, front, roman: /\p{Script=Latin}/u.test(front) ? '' : romanizeWord(front, course.language, net) || '', back: course.meaning(hit.id) }))
    }
  }
  return {
    kind,
    deck: PATH_DECKS[kind],
    lemmas: lemmas.map((hit) => hit.id),
    grammar: points.map((point) => point.id),
    add,
    needs: [...new Set([...add.map((card) => card.guid), ...needs])],
    ask: add.length > PATH_ADDS
  }
}

/**
 * The course's sentences a learner is ready for, easiest first: every word and grammar point known or being learned, but
 * at most `fresh` new ones (one new thing in a sentence is how a word is met).
 */
export function readySentences({ course, states, had = new Set(), fresh = 1, limit = 20, about = null }) {
  const out = []
  for (const sentence of course.sentences) {
    if (out.length >= limit) break
    if (had.has(sentence.id) || (about && !sentence.lemmas.includes(about) && !sentence.grammar.includes(about))) continue
    const missing = [...sentence.lemmas.filter((id) => !states.has(id)), ...sentence.grammar.filter((id) => !states.has(grammarLemma(id)))]
    if (missing.length <= fresh) out.push({ ...sentence, missing })
  }
  return out
}

/** New things a sentence may bring: more for someone starting out (Ich bin …: ich, sein, its form), one later on. */
const mostNew = (states) => (states.size < 40 ? 4 : states.size < 300 ? 2 : 1)

/**
 * The course's sentence to add next, or null: the most basic one that brings something new, but not too much; when there is
 * none, the one with the least missing.
 */
export function nextSentence({ course, states, had = new Set() }) {
  let least = null
  for (const sentence of readySentences({ course, states, had, fresh: Infinity, limit: Infinity })) {
    const count = sentence.missing.length
    if (count >= 1 && count <= mostNew(states)) return sentence
    if (!least || count < least.missing.length) least = sentence
  }
  return least
}

/** The grammar points a learner already knows, from the texts of cards they know (someone who starts with a full deck). */
export function knownGrammar(texts, { net, course }) {
  const seen = new Map()
  for (const text of new Set(texts)) for (const { id, sure } of grammarOf(text, { net, course })) if (sure) seen.set(id, (seen.get(id) || 0) + 1)
  return course.grammar.map((point) => point.id).filter((id) => (seen.get(id) || 0) >= KNOWN_IN_TEXTS)
}
