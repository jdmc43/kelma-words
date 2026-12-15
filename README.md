# @kelma/words

Kelma's word rules, the same in every app that works out what a learner knows: the Immersion
API (for kelmaimmersion.com, the Immersion app and the extension signed in to Kelma), the
Kelma Language Learning Extension without an account, and (ported to Kotlin, checked against
`tests/fixtures`) Kelma Review. Plain JavaScript, no dependencies: Node, browsers, React Native.

Design: [KelmaSync docs/words.md](https://github.com/jdmc43/kelma-sync/blob/design/words/docs/words.md).
Data: the [Kelma lexicon](https://github.com/jdmc43/kelma-lexicon) (CC BY-SA 4.0).

```js
import { loadNet, withBase, withLearner, lemmaStates, resolve } from '@kelma/words'

// The language: a lexicon net (and a dialect's base language).
const german = loadNet(netJson)                 // node: import { readNet } from '@kelma/words/node'

// The learner: their data as KelmaSync returns it.
const states = lemmaStates({ marks, links, cards })   // Map: 'de:Haus' → { state: 'memorizing', from: 'cards', … }

// A text: each word's lemma, state, how sure, and whether it gets a new-lemma dot.
resolve(['Ich ging in die Häusern'], { net: withLearner(german, { forms, userLemmas }), states })
// [{ text: 'ging', lemma: 'de:gehen', state: 'stable', sure: 0.97, dot: false, candidates: […] }, …]
```

## What's in it

| Module | |
|---|---|
| `keys` | A written word's key, as Kelma keys words: lower case, NFC, without Arabic's optional marks; Arabic spellings folded (أ إ آ → ا, ى → ي, ة → ه); Russian without stress marks; Romanian ș ț; Hebrew without its points; Persian and Urdu with their own ی ک (no zero-width non-joiner). |
| `known-word-keys` | Kelma's Arabic rules: clitics (و ف ب ل ك ال, pronoun endings, Darija's ما…ش). |
| `arabic-spelling` | Annotated and plain Arabic script: `compareSpellings(a, b)` → `'different'`, `'conflict'` (two words: عَلِمَ, عَلَّمَ), `'exact'`, `'compatible'`, `'plain'` (the letters alone can't tell). |
| `net` | The lexicon loader: `lookup(word)` (candidate lemmas with id, tags and confidence), `formsOf`, `lemma(id)`, `lemmaOf`, `isName`, `sameWord(a, b)` (true, false or 'maybe'), `romanOf(word)` (the net's reading: Chinese, Japanese, Hebrew…), `segment(text)` (a line's parts; a language written without spaces split into its likeliest words); `withBase(dialect, base)`: a dialect falling back on its base language. |
| `segment` | `createSegmenter(words, keyOf)`: Chinese, Japanese and Thai split by a dictionary's words (dynamic programming over their counts; an unknown katakana word whole, Thai's ๆ with its word). |
| `stages` | A card's stage, as Kelma Review names it: *unreviewed*, *in review*, *memorizing* (under 21 days), *stable*. |
| `state` | `lemmaStates({ marks, links, cards })`: ignored always wins; a mark newer than the cards' last review wins; else the furthest stage among the linked notes' cards (suspended ones don't count). |
| `line` | `lineWords(line, net?)`: the words of a line and where they are (split by the net where the language has no spaces); `lineParts(line, words)`, `isUnspaced(text)`. |
| `resolve` | `resolve(lines, { net, states })`, and `withLearner(net, { forms, userLemmas })`: the learner's corrections and own words over the lexicon. |
| `languages` | Kelma's language names (and dialects) → lexicon codes (`lexiconCode('Arabic', 'Moroccan')` → `ary`); where nets are (`netUrl`: jsDelivr for browsers, `releaseNetUrl`: the GitHub release for servers). |
| `netdb` | `writeNetDb(json, db)` writes a net into a SQLite database (the lexicon's `<code>.sqlite.gz`), `openNetDb(db)` gives the same net over it (`db`: node:sqlite's `DatabaseSync` or better-sqlite3). A word is looked up in the file, so a server keeps no language in memory; the same answers as the JSON net (the tests run both). `node.mjs`: `openNetFile(path)`, `writeNetFile(json, path)`. |
| `lexicon` | `createLexicon({ version, bytesOf, budget, openNet })` (`openNet(code)`: a net from its database instead of its JSON): each net loaded once on first use, a dialect's with its base behind it; the bytes come from wherever the app keeps them. With a `budget` (bytes), the nets used longest ago are let go once the loaded ones would take more (a loaded net takes about `NET_MEMORY_FACTOR` × its JSON: 50–150 MB for the large ones), and loaded again when needed. `romanizer(language, dialect)`: a language's romanization (below), with its net where it needs one. |
| `ops` | A learner's operations applied to their tables exactly as KelmaSync applies them (`applyOperation`, `operationError`; the shared `ops` fixture). |
| `tables` | `createWordTables({ load, save, cards, links })`: the tables kept by the app itself (the extension without Kelma), with KelmaSync's cursor and changes; cards from KelmaConnect or AnkiConnect, links from a card field's word. |
| `service` | `createWordsService(…)`: states, resolve, changes, explain and ops over a learner's data. The Immersion API runs it over KelmaSync; the extension without Kelma over its own tables. `serviceRequest(service, who)` answers `/user/words/*` in the app itself, so `createWordsClient` works the same either way. |
| `client` (`@kelma/words/client`) | For apps that only show words: `createWordsClient({ request, language })` keeps what the Immersion API's `/user/words/*` said (states, `resolve`, `changes`) and answers lookups (`stateOf`, `legacyStateOf`, `dotOf`, `info`); `set` shows the learner's action at once; `ops` writes; `explain` says why a word has its state, and `followsCards` whether its color follows a linked card (whose next review replaces a mark, so an app warns before one); `partsOf(line)` gives a resolved line's words as the API split them (Chinese, Japanese and Thai by the lexicon's words), so an app taps and colors the same words. It works nothing out. |
| `romanize` (`@kelma/words/romanize`) | `romanize(text, language)`: a word in Latin letters by fixed rules (offline, the same in every app, the shared `romanize` fixture): Russian BGN/PCGN, Ukrainian the national system (2010), Greek ELOT 743, each with its stress or accent kept; Arabic from its vowel marks with ALA-LC's letters (`null` for a word written without marks); Darija in the Darija chat alphabet the Darija Open Dataset writes (3 ع, 7 ح, 9 ق); Korean the Revised Romanization with its sound changes; Hindi, Marathi, Nepali, Bengali, Tamil, Telugu (Wiktionary's and ISO 15919's letters, Hindi's silent a dropped); Classical Greek the scholarly romanization; Japanese kana modified Hepburn (the particles は wa, へ e); Bulgarian, Serbian, Macedonian, Belarusian, Kazakh, Georgian and Armenian by their national systems. `romanizationsOf(lemma, language, net?)` romanizes a lemma's headword and forms (the net's readings first; a Darija form the dataset's own Latin spelling). `RULE_LANGUAGES`. |
| `reading` (`@kelma/words/reading`) | `romanizeWord(word, language, net?)`, `romanizeWords(list, …)`, `romanizeText(text, language, net?)` → `{ parts, line }`: a word's reading from the net (Chinese, Cantonese, Japanese, Hebrew with its prefixes, Persian, Urdu, Thai), Arabic's likeliest word's vowelled spelling (a one-letter proclitic with it), Darija's own Latin spelling, else the rules; `null` (shown as written) when nothing reads it. A line without spaces is split into its words first. `romanizationCode(name, dialect)` (`Chinese` → `zh`, `Korean` → `ko`, `Classical Greek` → `grc`). Apps offer it as Original, Hybrid (the script with its romanization) or Romanized only; no AI. |

Lemma ids: `<language>:<headword>` (Arabic script: the vowelled headword), with `:<part of
speech>` when two lemmas share a headword (`ar:أَنَّ:conj`); a learner's own word:
`user:<language>:<word>`.

## Fixtures

`tests/fixtures/*.json` are the cases every implementation must answer the same way (keys,
spellings, stages, states, resolve with small nets, operations). `npm test` runs them and the unit
tests; KelmaSync runs `ops.json` through its API (`TestWordsOperationsFixture`).

## Licence

Apache 2.0. `src/known-word-keys.js` is Kelma's word-key rules, kept identical with the copies
in Kelma's apps until they use this package.
