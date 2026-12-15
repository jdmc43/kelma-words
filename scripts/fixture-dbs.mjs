// tests/fixtures/nets-db/<net>.sqlite: the fixture nets (nets.json) as netdb.mjs writes them, for the ports that read
// net databases (Kelma Review): npm run fixtures:db after changing nets.json or the database format.
import { readFileSync, rmSync } from 'node:fs'
import { writeNetFile } from '../src/node.mjs'

const nets = JSON.parse(readFileSync(new URL('../tests/fixtures/nets.json', import.meta.url), 'utf8'))
for (const [name, json] of Object.entries(nets)) {
  if (!json?.lemmas) continue
  const file = new URL(`../tests/fixtures/nets-db/${name}.sqlite`, import.meta.url).pathname
  rmSync(file, { force: true })
  await writeNetFile(json, file)
}
