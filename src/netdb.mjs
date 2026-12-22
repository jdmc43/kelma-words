// A lemma net in a SQLite database (the lexicon's .sqlite.gz): the same lookups as a net held in memory
// (net.mjs's createNet over this index), but a word is looked up in the file instead of every form of the
// language being kept in memory (50–150 MB a language in memory; a few hundred kilobytes this way).
//
//   writeNetDb(json, db, { readable })   the lexicon's build: a net's JSON into an empty database
//   openNetDb(db)                        a net over a database: { lookup, lemma, formsOf, segment, … }
//
// db: a synchronous SQLite connection with prepare(sql) → { all(...params), get(...params), run(...params) } and
// exec(sql): node:sqlite's DatabaseSync and better-sqlite3 both are (node.mjs opens a file with node:sqlite).
//
// The tables: lemmas (a lemma by its index, id, key, and by frequency), forms (a lemma's forms in order), hits and folded (a key's
// hits in order, as net.mjs's maps keep them), roman (readings), names, joins, words (a language written without
// spaces: the splitter's dictionary, with whether the romanization rules read each word), meta.
import { createNet, memoryIndex } from './net.mjs'
import { createSegmenter, LONGEST_WORD } from './segment.mjs'
import { folds, wordKey } from './keys.mjs'

export const NET_DB_FORMAT = 'kelma-lemma-db/1'

const SCHEMA = `
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE lemmas (idx INTEGER PRIMARY KEY, word TEXT NOT NULL, key TEXT NOT NULL, pos TEXT NOT NULL, count INTEGER NOT NULL,
  sources TEXT NOT NULL, spelling TEXT NOT NULL, id TEXT NOT NULL UNIQUE);
CREATE INDEX lemmas_key ON lemmas (key);
CREATE INDEX lemmas_frequency ON lemmas (count DESC, idx);
CREATE TABLE forms (lemma INTEGER NOT NULL, ord INTEGER NOT NULL, form TEXT NOT NULL, tags TEXT NOT NULL, PRIMARY KEY (lemma, ord)) WITHOUT ROWID;
CREATE TABLE hits (key TEXT NOT NULL, ord INTEGER NOT NULL, lemma INTEGER NOT NULL, tags TEXT, reliability REAL NOT NULL, spellings TEXT,
  PRIMARY KEY (key, ord)) WITHOUT ROWID;
CREATE TABLE folded (key TEXT NOT NULL, ord INTEGER NOT NULL, lemma INTEGER NOT NULL, tags TEXT, reliability REAL NOT NULL, spellings TEXT,
  PRIMARY KEY (key, ord)) WITHOUT ROWID;
CREATE TABLE roman (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE names (key TEXT PRIMARY KEY) WITHOUT ROWID;
CREATE TABLE joins (key TEXT PRIMARY KEY) WITHOUT ROWID;
CREATE TABLE words (key TEXT PRIMARY KEY, count INTEGER NOT NULL, readable INTEGER NOT NULL) WITHOUT ROWID;
`

// A hit's tags: null (the lemma itself) as NULL, a list as its ids joined ('' for none).
const tagsText = (tags) => (tags == null ? null : tags.join(','))
const tagsOf = (text) => (text == null ? null : text === '' ? [] : text.split(',').map(Number))

/**
 * Writes a net (its JSON) into an empty database.
 * @param {object} json the net (kelma-lemma-net v1)
 * @param {{ prepare: Function, exec: Function }} db
 * @param {{ readable?: (key: string) => boolean }} [options] the words the romanization rules read without the net
 *   (reading.mjs's readableBy for the net's language): the splitter's second dictionary
 */
export function writeNetDb(json, db, { readable = null } = {}) {
  const index = memoryIndex(json)
  const { lemmas, exactMap, foldedMap, roman, names, joins, segmenterWords } = index.internals
  db.exec(SCHEMA)
  // (Version 1 of the format: SQLite drivers that keep a schema version, Android's and iOS's, open it as it is.)
  db.exec('PRAGMA user_version = 1')
  db.exec('BEGIN')
  try {
    const meta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)')
    meta.run('format', NET_DB_FORMAT)
    meta.run('language', index.language)
    meta.run('base', JSON.stringify(index.base))
    meta.run('rules', JSON.stringify(index.rules))
    meta.run('tags', JSON.stringify(index.tags))
    meta.run('lemma_count', String(index.lemmaCount))
    const lemma = db.prepare('INSERT INTO lemmas (idx, word, key, pos, count, sources, spelling, id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    const form = db.prepare('INSERT INTO forms (lemma, ord, form, tags) VALUES (?, ?, ?, ?)')
    for (const entry of lemmas) {
      lemma.run(entry.index, entry.word, entry.key, entry.pos || '', entry.count || 0, String(entry.sources || ''), entry.spelling, entry.id)
      entry.forms.forEach(([text, tagIds], ord) => form.run(entry.index, ord, text, tagsText(tagIds || [])))
    }
    const hits = (table, map) => {
      const insert = db.prepare(`INSERT INTO ${table} (key, ord, lemma, tags, reliability, spellings) VALUES (?, ?, ?, ?, ?, ?)`)
      for (const [key, list] of map) {
        list.forEach((hit, ord) => insert.run(key, ord, hit.lemma.index, tagsText(hit.tags), hit.reliability, hit.spellings ? JSON.stringify(hit.spellings) : null))
      }
    }
    hits('hits', exactMap)
    if (foldedMap) hits('folded', foldedMap)
    const reading = db.prepare('INSERT INTO roman (key, value) VALUES (?, ?)')
    for (const [key, value] of Object.entries(roman || {})) reading.run(key, value)
    const name = db.prepare('INSERT INTO names (key) VALUES (?)')
    for (const key of names) name.run(key)
    const join = db.prepare('INSERT INTO joins (key) VALUES (?)')
    for (const key of joins) join.run(key)
    if (index.rules.unspaced) {
      // The splitter's dictionary as memoryDictionary keeps it (a key's largest count), and the same for the words
      // the romanization can read (those with a reading, or that its rules read).
      const counts = new Map()
      for (const [key, count] of segmenterWords()) if (key && (counts.get(key) ?? -1) < count) counts.set(key, count)
      const word = db.prepare('INSERT INTO words (key, count, readable) VALUES (?, ?, ?)')
      const sizes = { all: { total: 0, size: 0, longest: 1 }, readable: { total: 0, size: 0, longest: 1 } }
      const add = (into, key, count) => {
        into.total += count
        into.size++
        const length = [...key].length
        if (length > into.longest) into.longest = Math.min(length, LONGEST_WORD)
      }
      for (const [key, count] of counts) {
        const canRead = Boolean(roman && roman[key]) || Boolean(readable && readable(key))
        word.run(key, count, canRead ? 1 : 0)
        add(sizes.all, key, count)
        if (canRead) add(sizes.readable, key, count)
      }
      meta.run('words_all', JSON.stringify(sizes.all))
      meta.run('words_readable', JSON.stringify(sizes.readable))
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  db.exec('ANALYZE')
}

/** The index createNet reads, over a database written by writeNetDb. */
export function dbIndex(db) {
  const statements = new Map()
  const statement = (sql) => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql))
    return statements.get(sql)
  }
  const meta = Object.fromEntries(statement('SELECT key, value FROM meta').all().map((row) => [row.key, row.value]))
  if (meta.format !== NET_DB_FORMAT) throw new Error(`Not a lemma net database (${meta.format || 'no format'})`)
  const rules = JSON.parse(meta.rules)
  // The lemmas met so far (a lookup's hits share them), at most a few tens of thousands.
  const lemmas = new Map()
  const lemmaOf = (row) => {
    let lemma = lemmas.get(row.idx)
    if (!lemma) {
      if (lemmas.size >= 50_000) lemmas.clear()
      lemma = { index: row.idx, word: row.word, key: row.key, pos: row.pos, count: row.count, sources: row.sources, spelling: row.spelling, id: row.id }
      lemmas.set(row.idx, lemma)
    }
    return lemma
  }
  const hitsIn = (table) => (key) => {
    const rows = statement(`SELECT h.tags AS tags, h.reliability AS reliability, h.spellings AS spellings, l.idx AS idx, l.word AS word,
      l.key AS key, l.pos AS pos, l.count AS count, l.sources AS sources, l.spelling AS spelling, l.id AS id
      FROM ${table} h JOIN lemmas l ON l.idx = h.lemma WHERE h.key = ? ORDER BY h.ord`).all(key)
    if (!rows.length) return null
    return rows.map((row) => ({ lemma: lemmaOf(row), tags: tagsOf(row.tags), reliability: row.reliability, spellings: row.spellings ? JSON.parse(row.spellings) : null }))
  }
  const has = (table) => (key) => Boolean(statement(`SELECT 1 AS found FROM ${table} WHERE key = ?`).get(key))
  // The splitter's dictionary: its sizes from meta, a line's pieces counted in one question (in chunks).
  const dictionaries = new Map()
  const dictionary = (readable) => {
    const which = readable ? 'readable' : 'all'
    if (!dictionaries.has(which)) {
      const sizes = JSON.parse(meta[`words_${which}`] || '{"total":0,"size":0,"longest":1}')
      dictionaries.set(which, {
        ...sizes,
        counts(keys) {
          const found = new Map()
          const list = [...keys].filter(Boolean)
          for (let start = 0; start < list.length; start += 400) {
            const chunk = list.slice(start, start + 400)
            const rows = statement(`SELECT key, count FROM words WHERE key IN (${chunk.map(() => '?').join(',')})${readable ? ' AND readable = 1' : ''}`).all(...chunk)
            for (const row of rows) found.set(row.key, row.count)
          }
          return found
        }
      })
    }
    return dictionaries.get(which)
  }
  const segmenters = new Map()
  return {
    language: meta.language,
    base: JSON.parse(meta.base),
    rules,
    tags: JSON.parse(meta.tags),
    lemmaCount: Number(meta.lemma_count),
    exact: hitsIn('hits'),
    folded: folds(rules) ? hitsIn('folded') : null,
    lemmasWithKey: (key) => statement('SELECT * FROM lemmas WHERE key = ? ORDER BY idx').all(key).map(lemmaOf),
    lemmaById: (id) => {
      const row = statement('SELECT * FROM lemmas WHERE id = ?').get(id)
      return row ? lemmaOf(row) : null
    },
    formsOf: (lemma) => statement('SELECT form, tags FROM forms WHERE lemma = ? ORDER BY ord').all(lemma.index).map((row) => [row.form, tagsOf(row.tags) || []]),
    roman: (key) => statement('SELECT value FROM roman WHERE key = ?').get(key)?.value || null,
    isName: has('names'),
    isJoin: has('joins'),
    // (The database's second dictionary was written for the romanization's own readable words, the only ones asked.)
    segmenter: (readable) => {
      const which = readable ? 'readable' : 'all'
      if (!segmenters.has(which)) segmenters.set(which, createSegmenter(dictionary(readable), (word) => wordKey(word, rules)))
      return segmenters.get(which)
    }
  }
}

/** A net over a database written by writeNetDb. */
export function openNetDb(db) {
  return createNet(dbIndex(db))
}
