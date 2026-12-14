// @kelma/words: Kelma's word rules, the same in every app that works word states out.
export { wordKey, alternateKey, foldKey, stripArabicMarks, arabicKey } from './keys.mjs'
export { arabicBases, arabicMatcher, isArabicFamily } from './known-word-keys.js'
export { spelling, hasMarks, letters, annotated, compareSpellings } from './arabic-spelling.mjs'
export { loadNet, withBase, SOURCE_RELIABILITY, PATH_FACTOR, MARKS_FACTOR } from './net.mjs'
export { STAGES, STAGE_LABELS, STAGE_COLORS, STABLE_INTERVAL_DAYS, cardStage, furtherStage } from './stages.mjs'
export { lemmaStates } from './state.mjs'
export { lineWords } from './line.mjs'
export { resolve, withLearner } from './resolve.mjs'
