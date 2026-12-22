// tests/fixtures/course.json: what grammarOf, planCard and the rest answer for real sentences of six languages, over
// small cuts of their nets and courses. Kelma Review's Kotlin port checks the same file.
//   node scripts/fixture-course.mjs ../kelma-lexicon
import fs from 'node:fs'
import zlib from 'node:zlib'
import { grammarLemma, grammarOf, knownGrammar, lemmasOf, nextSentence, lineWords, loadCourse, loadNet, planCard, readySentences, withBase } from '../src/index.mjs'

const lexicon = process.argv[2]
const read = (file) => JSON.parse(zlib.gunzipSync(fs.readFileSync(`${lexicon}/${file}`)))
const TEXTS = {
  es: ['Quiero que hables más despacio.', 'Yo hablaba con ella.', 'Hablaba con ella.', '¿Qué lo causó?', 'Voy a comer.', 'Lo he visto.', 'Está hablando.', 'la casa', 'hablo', 'despacio', 'Tom come las manzanas.', 'No me gusta el café.', 'Si hablara español, te ayudaría.', 'Ella es más alta que yo.'],
  de: ['Ich habe das Buch gestern gekauft.', 'Die Kinder spielen im Garten.', 'Sie sieht den Mann.', 'Sie gehen nach Hause.', 'Ich stehe um sieben auf.', 'Ich weiß, dass er kommt.', 'das Haus', 'gegangen', 'Wir können das nicht machen.', 'Es wird morgen regnen.'],
  ary: ['katkhrj', 'katkhrej', 'نتا كتخرج مع صحابك كل نهار', 'هي كاتخرج كل نهار', 'بغيت نمشي للدار', 'ما عرفتش فين مشا', 'أنا عيان', 'غادي نمشي', 'makan3refch', 'كنكتب'],
  ja: ['私は学生です。', 'パンを食べます。', '東京に行きたいです。', '食べています。', '本', '雨が降ったら、行きません。'],
  ru: ['Я читаю книгу.', 'Она читала книгу.', 'У меня есть брат.', 'Это дом.', 'Он учится.', 'Мы сделаем это.'],
  zh: ['我是学生。', '你去过中国吗？', '我吃了苹果。', '她比我高。', '书']
}
const SENTENCES = 40
const out = { format: 'kelma-course-cases', version: 1, nets: {}, courses: {}, grammar: [], lemmas: [], segments: [], lookups: [], plans: [], ready: [], next: [], known: [] }

/** A net with only the lemmas (and, unspaced, the words) these texts touch. */
function cut(net, texts, full) {
  const keep = new Set()
  const pieces = new Set()
  for (const text of texts) {
    for (const word of lineWords(text, full)) for (const hit of full.lookup(word.text)) keep.add(hit.id)
    if (net.rules?.unspaced) for (let from = 0; from < text.length; from++) for (let to = from + 1; to <= Math.min(text.length, from + 8); to++) pieces.add(text.slice(from, to))
  }
  const seen = new Map()
  for (const [word, , , , , headword] of net.lemmas) seen.set(headword || word, (seen.get(headword || word) || 0) + 1)
  // A lemma that shares its headword keeps the others too: its id says so.
  const spellings = new Set([...keep].map((id) => id.slice(net.language.length + 1).split(':')[0]))
  const lemmas = net.lemmas.filter(([word, pos, , , , headword]) => spellings.has(headword || word) || (net.rules?.unspaced && pieces.has(word)))
  const tagAt = new Map([['', 0]])
  const tags = ['']
  const own = lemmas.map(([word, pos, count, forms, sources, ...rest]) => [word, pos, count, forms.map(([form, ids, ...source]) => [form, ids.map((id) => {
    const tag = net.tags[id]
    if (!tagAt.has(tag)) { tagAt.set(tag, tags.length); tags.push(tag) }
    return tagAt.get(tag)
  }), ...source]), sources, ...rest])
  const some = (map) => Object.fromEntries(Object.entries(map || {}).filter(([key]) => pieces.has(key)))
  return { format: net.format, version: 1, language: net.language, base: net.base, rules: net.rules, tags, names: (net.names || []).filter((name) => ['tom'].includes(name)), lemmas: own, ...(net.rules?.unspaced ? { words: (net.words || []).filter((word) => pieces.has(word)), counts: some(net.counts), roman: some(net.roman) } : {}) }
}

for (const [language, texts] of Object.entries(TEXTS)) {
  const raw = read(`nets/${language}.json.gz`)
  const baseRaw = raw.base ? read(`nets/${raw.base.language}.json.gz`) : null
  const full = baseRaw ? withBase(loadNet(structuredClone(raw)), loadNet(structuredClone(baseRaw))) : loadNet(structuredClone(raw))
  out.nets[language] = cut(raw, texts, full)
  if (baseRaw) out.nets[raw.base.language] = cut(baseRaw, texts, full)
  const json = read(`courses/${language}.json.gz`)
  const step = Math.floor(json.sentences.length / SENTENCES)
  const picked = json.sentences.filter((_, at) => at % step === 0).slice(0, SENTENCES)
  const ids = [...new Set(picked.flatMap((sentence) => sentence[3].map((at) => json.lemmas[at])))]
  const net = baseRaw ? withBase(loadNet(structuredClone(out.nets[language])), loadNet(structuredClone(out.nets[raw.base.language]))) : loadNet(structuredClone(out.nets[language]))
  const used = new Set([...ids, ...texts.flatMap((text) => lemmasOf(text, net).lemmas)])
  out.courses[language] = { ...json, lemmas: ids, meanings: json.meanings.filter(([id]) => used.has(id)), sentences: picked.map(([id, text, english, lemmas, grammar, roman]) => [id, text, english, lemmas.map((at) => ids.indexOf(json.lemmas[at])), grammar, roman]) }
  const course = loadCourse(structuredClone(out.courses[language]))
  for (const text of texts) {
    out.grammar.push({ language, text, expected: grammarOf(text, { net, course }) })
    out.lemmas.push({ language, text, expected: lemmasOf(text, net) })
    if (net.unspaced) out.segments.push({ language, text, expected: lineWords(text, net) })
    out.lookups.push({ language, words: lineWords(text, net).map((word) => [word.text, net.lookup(word.text).slice(0, 3).map((hit) => [hit.id, hit.via, hit.confidence])]) })
    const plan = (states, notes) => out.plans.push({ language, text, states, notes, expected: planCard({ text }, { net, course, states: new Map(Object.entries(states).map(([id, state]) => [id, { state }])), notes: new Map(Object.entries(notes)) }) })
    plan({}, {})
    // Half of it known: the first lemma learned, the second being learned with a card, the first point marked.
    const { lemmas } = lemmasOf(text, net)
    const [point] = grammarOf(text, { net, course })
    plan({ ...(lemmas[0] ? { [lemmas[0]]: 'stable' } : {}), ...(lemmas[1] ? { [lemmas[1]]: 'inreview' } : {}), ...(point ? { [grammarLemma(point.id)]: 'memorizing' } : {}) }, { ...(lemmas[1] ? { [lemmas[1]]: 'note-1' } : {}), ...(point ? { [grammarLemma(point.id)]: 'note-g' } : {}) })
  }
  const first = course.sentences.slice(0, 12)
  const states = Object.fromEntries([...first.flatMap((sentence) => sentence.lemmas), ...first.flatMap((sentence) => sentence.grammar.map(grammarLemma))].map((id) => [id, 'memorizing']))
  for (const fresh of [0, 1]) out.ready.push({ language, states: Object.keys(states), had: [first[0].id], fresh, limit: 15, expected: readySentences({ course, states: new Map(Object.entries(states).map(([id, state]) => [id, { state }])), had: new Set([first[0].id]), fresh, limit: 15 }).map(({ id, missing }) => ({ id, missing })) })
  // Eight sentences added one after the other, by someone starting out and by someone with those words and points.
  for (const start of [{}, states]) {
    const learned = new Map(Object.entries(start).map(([id, state]) => [id, { state }]))
    const had = new Set()
    const expected = []
    for (let count = 0; count < 8; count++) {
      const next = nextSentence({ course, states: learned, had })
      if (!next) break
      expected.push(next.id)
      had.add(next.id)
      for (const id of next.missing) learned.set(id.includes(':g:') ? grammarLemma(id) : id, { state: 'unreviewed' })
    }
    out.next.push({ language, states: Object.keys(start), expected })
  }
  out.known.push({ language, texts: [...texts, ...texts.map((text) => `${text} `), ...texts.map((text) => ` ${text}`)], expected: knownGrammar([...texts, ...texts.map((text) => `${text} `), ...texts.map((text) => ` ${text}`)], { net, course }) })
}
fs.writeFileSync(new URL('../tests/fixtures/course.json', import.meta.url), `${JSON.stringify(out)}\n`)
console.log(Object.fromEntries(Object.entries(out).map(([key, value]) => [key, Array.isArray(value) ? value.length : typeof value === 'object' ? Object.keys(value).length : value])))
