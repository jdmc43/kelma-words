// Node only: a net from a gzipped file, or from a SQLite file (node:sqlite: Node 22.13 and later).
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { loadNet } from './net.mjs'
import { openNetDb, writeNetDb } from './netdb.mjs'
import { readableBy, romanizationCode } from './reading.mjs'

export function readNet(file) {
  return loadNet(JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')))
}

async function sqlite() {
  return (await import('node:sqlite')).DatabaseSync
}

/** A net over a SQLite file written by writeNetFile (read only): the net, and close() for the file. */
export async function openNetFile(file) {
  const DatabaseSync = await sqlite()
  const db = new DatabaseSync(file, { readOnly: true })
  const net = openNetDb(db)
  return Object.assign(net, { close: () => db.close() })
}

/**
 * Writes a net's JSON into a new SQLite file (the lexicon's build). The splitter's second dictionary is the words the
 * net's language's romanization rules read (reading.mjs's readableBy), as the romanization asks for it.
 */
export async function writeNetFile(json, file) {
  const DatabaseSync = await sqlite()
  const db = new DatabaseSync(file)
  try {
    const code = romanizationCode(json.language) || json.language
    writeNetDb(json, db, { readable: json.rules?.unspaced ? readableBy(code) : null })
    db.exec('VACUUM')
  } finally {
    db.close()
  }
}
