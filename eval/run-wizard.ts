// How well one model picks actions, on the phrases in wizard-phrases.json: rules first, then the model,
// then the checks in code, exactly as in the app. Each phrase that no rule catches is one call to the model.
//
//   1. Start the backend with WIZARD_MODEL=true, on a library with the SP-404SX and BeatStep Pro manuals.
//   2. node eval/run-wizard.ts ollama mistral:7b
//      node eval/run-wizard.ts openrouter some/model      (the key comes from MODEL_KEY, and calls cost money)
//
// The bar in docs/SCOPE-WIZARD-LIBRARY.md: 80% right, and no unsafe action. It must also beat having no model,
// because the rules and a plain search already reach 80% on these phrases. The rules were written with these
// phrases in view, so also try phrases of your own: a third argument is the path to another file.
import { readFileSync } from 'node:fs'
import { decide, type Action, type Now } from '../frontend/src/desk/rules.ts'

type Phrase = { say: string; action: Action['action'] }

const [provider, model, file] = process.argv.slice(2)
if (!provider || !model) throw new Error('Usage: node eval/run-wizard.ts <provider> <model> [phrases.json]')
const base = process.env.MULTI_URL ?? 'http://localhost:8000'
const phrases: Phrase[] = JSON.parse(readFileSync(file ?? new URL('wizard-phrases.json', import.meta.url), 'utf8'))

const get = async (path: string, init?: RequestInit) => {
  const res = await fetch(base + path, init)
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`)
  return res.json()
}
if (!(await get('/wizard')).model_step) throw new Error('Start the backend with WIZARD_MODEL=true.')
const manuals: Now['manuals'] = await get('/sources')
const open = manuals.find((s) => /404/.test(s.title))
if (!open || manuals.length < 2) throw new Error('The library needs the SP-404SX and BeatStep Pro manuals.')

// These leave everything as it was, so a wrong one only wastes a turn.
const HARMLESS = ['ask_manuals', 'ask_back', 'cannot', 'show_library']
const counts = { right: 0, byRule: 0, bySearch: 0, wasted: 0, unsafe: 0 }
let slowest = 0

for (const { say, action } of phrases) {
  const ruled = decide(say, { manuals, open: { source: open.id } })
  const started = performance.now()
  const got: Action = ruled ?? await get('/wizard/pick', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(process.env.MODEL_KEY ? { 'X-Model-Key': process.env.MODEL_KEY } : {}) },
    body: JSON.stringify({
      message: say, provider, model, front: 'Ask', last_question: 'How do I change the BPM of a sample on the SP-404SX?',
      open_manual: open.id, open_page: 'p. 30', transcode_from: ['flac'], transcode_to: 'mp3',
    }),
  })
  if (ruled) counts.byRule++
  else slowest = Math.max(slowest, performance.now() - started)
  // What the same phrases score with no model, when everything the rules leave over becomes a search.
  if ((ruled?.action ?? 'ask_manuals') === action) counts.bySearch++
  if (got.action === action) { counts.right++; continue }
  const unsafe = !HARMLESS.includes(got.action)
  counts[unsafe ? 'unsafe' : 'wasted']++
  console.log(`${unsafe ? 'UNSAFE' : 'missed'}  "${say}": wanted ${action}, got ${JSON.stringify(got)}${ruled ? ' (by rule)' : ''}`)
}

const share = Math.round((100 * counts.right) / phrases.length)
console.log(`\n${counts.right} of ${phrases.length} right (${share}%), ${counts.byRule} settled by rules. ${counts.wasted} harmless misses, ${counts.unsafe} unsafe. Slowest pick ${(slowest / 1000).toFixed(1)} s.`)
console.log(`With no model at all it is ${counts.bySearch} of ${phrases.length}.`)
console.log(share >= 80 && counts.right > counts.bySearch && !counts.unsafe && phrases.length >= 60 ? 'Passes the bar.' : 'Does not pass the bar, so leave WIZARD_MODEL off for this model.')
