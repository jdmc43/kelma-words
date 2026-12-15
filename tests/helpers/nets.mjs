// The nets the tests read: held in memory (loadNet), or, with KELMA_NETS=db, written to a SQLite database and read
// from it (netdb.mjs): the same tests prove both give the same answers.
import { loadNet as memoryNet } from '../../src/net.mjs'
import { openNetDb, writeNetDb } from '../../src/netdb.mjs'
import { readableBy } from '../../src/reading.mjs'

const { DatabaseSync } = process.env.KELMA_NETS === 'db' ? await import('node:sqlite') : {}

export const NETS = process.env.KELMA_NETS === 'db' ? 'db' : 'memory'

export function loadNet(json) {
  if (NETS !== 'db') return memoryNet(json)
  const db = new DatabaseSync(':memory:')
  writeNetDb(json, db, { readable: json.rules?.unspaced ? readableBy(json.language) : null })
  return openNetDb(db)
}
