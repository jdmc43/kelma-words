// Node only: a net from a gzipped file.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { loadNet } from './net.mjs'

export function readNet(file) {
  return loadNet(JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')))
}
