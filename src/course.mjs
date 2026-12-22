// A language's course (the lexicon's courses/<code>.json.gz): its grammar points, each with a card and the way to
// see it in a text, and common sentences with the lemmas and the grammar points they need.
//
//   const course = loadCourse(json)
//   grammarOf('Anna habla despacio.', { net, course }) → [{ id: 'es:g:present-3sg', words: [1], sure: false }]
//
// A point's matchers (any one of them is enough), over a text's words:
//   { t: [tags], n: [tags], p: [parts of speech], l: [lemma ids] }  a word with a tagging that has all of t, none of n
//                                                                   (e: 1: every one of its taggings: a form of that case alone)
//   { w: [word keys] }                                              one of these words as written
//   { s: [matcher, …], g: 2 }                                       these, in order, at most g words between two
//   { r: 'pattern' }                                                the text (lower case) against a pattern
//   …, v: 0                                                         and only in a text without a verb (no "is": أنا عيان)
// Several points can fit one word (Spanish hablaba: I or he was speaking): the one whose person the sentence's pronoun
// names is taken, without a pronoun the third person's, else the earliest in the course; sure says whether there was
// only one, or a pronoun named it.
import { lineWords } from './line.mjs'

/** The least confidence of a word's likeliest lemma for its tags to count. */
export const GRAMMAR_CONFIDENCE = 0.1

/** @param {object} json a course file's JSON */
export function loadCourse(json) {
  const byId = new Map(json.grammar.map((point, rank) => [point.id, { ...point, rank }]))
  const sentences = json.sentences.map(([id, text, english, lemmas, grammar, roman]) => ({
    id, text, english, roman: roman || '', lemmas: lemmas.map((at) => json.lemmas[at]), grammar: grammar.map((at) => json.grammar[at].id)
  }))
  const meanings = new Map(json.meanings || [])
  return { ...json, sentences, meaning: (id) => meanings.get(id) || '', point: (id) => byId.get(id) || null, rankOf: (id) => byId.get(id)?.rank ?? Infinity }
}

/**
 * A word's likeliest lemma. With Arabic's article it isn't a verb: الدار and للدار are the house, though دار is also "he did".
 */
export function likeliest(word, net) {
  const hits = net.lookup(word)
  const nouns = /^(ال|لل)\p{L}{2}/u.test(word) ? hits.filter((hit) => hit.pos !== 'verb') : []
  return nouns[0] || hits[0] || null
}

/** A text's words as matchers read them: { text, key, id, pos, taggings: [[tag]] }. */
export function taggedWords(text, net) {
  return lineWords(text, net).map((word) => {
    const hit = likeliest(word.text, net)
    if (!hit || hit.confidence < GRAMMAR_CONFIDENCE) return { text: word.text, key: net.keyOf(word.text), id: null, pos: [], taggings: [] }
    // The headword itself: its own cells (gehen: infinitive, we and they, present).
    const tags = hit.tags.length ? hit.tags : ownCells(net, hit.id)
    return { text: word.text, key: net.keyOf(word.text), id: hit.id, pos: hit.pos.split(' '), taggings: tags.length ? tags.map((tagging) => tagging.split(' ')) : [[]] }
  })
}

function ownCells(net, id) {
  const lemma = net.lemma(id)
  if (!lemma) return []
  const key = net.keyOf(lemma.lemma)
  return lemma.forms.filter((form) => net.keyOf(form.form) === key).flatMap((form) => form.tags)
}

/** Whether a word is a tag matcher's: one of its taggings with every tag wanted and none refused. */
export function wordMatches(word, matcher) {
  if (matcher.w) return matcher.w.includes(word.key)
  if (matcher.l && !matcher.l.includes(word.id)) return false
  if (matcher.p && !matcher.p.some((pos) => word.pos.includes(pos))) return false
  if (!matcher.t && !matcher.n) return Boolean(matcher.l || matcher.p)
  const fits = (tagging) => (matcher.t || []).every((tag) => tagging.includes(tag)) && !(matcher.n || []).some((tag) => tagging.includes(tag))
  return matcher.e ? word.taggings.length > 0 && word.taggings.every(fits) : word.taggings.some(fits)
}

/** Where a matcher holds: the words of each place, or [[]] for a pattern over the whole text. */
function places(matcher, words, text) {
  if (matcher.v === 0 && words.some((word) => word.pos.includes('verb'))) return []
  if (matcher.r) return new RegExp(matcher.r, 'u').test(text) ? [[]] : []
  if (!matcher.s) return words.flatMap((word, at) => (wordMatches(word, matcher) ? [[at]] : []))
  const found = []
  const follow = (step, from, taken) => {
    if (step === matcher.s.length) {
      found.push(taken)
      return true
    }
    const last = taken.length ? Math.min(words.length - 1, from + (matcher.g ?? 0)) : words.length - 1
    for (let at = from; at <= last; at++) if (wordMatches(words[at], matcher.s[step]) && follow(step + 1, at + 1, [...taken, at]) && taken.length) return true
    return false
  }
  follow(0, 0, [])
  return found
}

/**
 * The grammar points a text uses, in the course's order.
 * @returns {{ id: string, words: number[], sure: boolean, taught: number[] }[]} words: which words use it; taught: those the
 *   point teaches itself (el and la, by the articles' point), so they need no word card
 */
export function grammarOf(text, { net, course }) {
  const words = taggedWords(text, net)
  const lower = String(text ?? '').toLowerCase()
  // The persons the sentence's pronouns name (German sie: she or they); none: he, she, it or they.
  const named = words.flatMap((word) => (course.pronouns?.[word.key] || '').split(' ').filter(Boolean))
  const cues = named.length ? named : ['3sg', '3pl', '3msg', '3fsg']
  const found = new Map()
  const together = (a, b) => [...new Set([...a, ...b])].sort((x, y) => x - y)
  const take = (point, at, sure, taught = []) => {
    const had = found.get(point.id) || { id: point.id, words: [], sure: false, taught: [] }
    found.set(point.id, { ...had, words: together(had.words, at), sure: had.sure || sure, taught: together(had.taught, taught) })
  }
  // One word's readings compete (its tags); words, constructions and patterns don't.
  const perWord = words.map(() => [])
  for (const point of course.grammar) {
    for (const matcher of point.match) {
      const reading = Boolean(matcher.t || matcher.n)
      for (const at of places(matcher, words, lower)) {
        if (reading) perWord[at[0]].push(point)
        // (A point about certain words, el and la, or to be: ser, teaches them.)
        else take(point, at, true, matcher.w || (matcher.l && !matcher.p) ? at : [])
      }
    }
  }
  perWord.forEach((points, at) => {
    const several = [...new Set(points)]
    // Points that aren't a paradigm's cells (a gender, a case) stand beside the one cell taken.
    const cells = several.filter((point) => point.cell)
    for (const point of several.filter((each) => !each.cell)) take(point, [at], true)
    if (!cells.length) return
    const cued = cells.find((point) => cues.includes(point.cell))
    take(cued || cells[0], [at], cells.length === 1 || Boolean(cued && named.length))
  })
  return [...found.values()].sort((a, b) => course.rankOf(a.id) - course.rankOf(b.id))
}

/** The lemmas a text needs, names left out: the likeliest of each word; unknown: words the lexicon hasn't. */
export function lemmasOf(text, net) {
  const lemmas = []
  const unknown = []
  for (const word of lineWords(text, net)) {
    const hit = likeliest(word.text, net)
    if (hit && hit.confidence >= GRAMMAR_CONFIDENCE) {
      if (!lemmas.includes(hit.id)) lemmas.push(hit.id)
    } else if (!net.isName?.(word.text)) unknown.push(word.text)
  }
  return { lemmas, unknown }
}
