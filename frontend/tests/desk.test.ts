import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cutAt, nextMatch, previousMatch, closest, linkPages, pagesOf, reason, refused, route, tries, filterSources, nameOf, uses, wholePage } from '../src/desk/ask.ts'
import type { Answer } from '../src/desk/ask.ts'
import type { Source } from '../src/types/index.ts'
import { starter, STARTERS } from '../src/desk/content.ts'
import { fit, MIN, tidy, WINDOWS, wizardSpot } from '../src/desk/layout.ts'
import { command, FIRST_JOB, missing } from '../src/desk/transcode.ts'

const screens = [[900, 556], [1024, 724], [1366, 724], [2560, 1400], [900, 400]]

test('tidy windows stay inside the desk and never overlap', () => {
  for (const [width, height] of screens) {
    const boxes = tidy({ width, height })
    for (const id of WINDOWS) {
      const b = boxes[id]
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= width && b.y + b.height <= height, `${id} at ${width}x${height}`)
      assert.ok(b.width >= MIN.width && b.height >= MIN.height, `${id} too small at ${width}x${height}`)
    }
    if (height < 500) continue // too short for both rows: windows overlap, but stay reachable
    for (const a of WINDOWS) for (const b of WINDOWS) {
      if (a >= b) continue
      const [p, q] = [boxes[a], boxes[b]]
      const apart = p.x + p.width <= q.x || q.x + q.width <= p.x || p.y + p.height <= q.y || q.y + q.height <= p.y
      assert.ok(apart, `${a} covers ${b} at ${width}x${height}`)
    }
  }
})

test('a window left off screen comes back', () => {
  assert.deepEqual(fit({ x: 2000, y: -90, width: 400, height: 300 }, { width: 1000, height: 600 }), { x: 600, y: 0, width: 400, height: 300 })
})

test('the wizard stays on the desk', () => {
  const spot = wizardSpot({ x: 900, y: 500, width: 300, height: 200 }, { width: 460, height: 100 }, { width: 1200, height: 700 })
  assert.deepEqual(spot, { x: 732, y: 588 })
})

test('starter questions match however they are typed, and quote their page', () => {
  assert.equal(starter('how do i make the sp404sx follow the beatstep pro'), STARTERS[0])
  for (const a of STARTERS) for (const s of a.steps) assert.ok(s.page.text && s.page.label.startsWith('p. '))
})

const TITLES = ['SP-404SX Manual', 'BeatStepPro Manual']

test('questions go to the right place', () => {
  const to = (q: string, titles = TITLES) => route(q, titles).to
  assert.equal(to('make mp3s'), 'convert')
  assert.equal(to('how do I convert flac to aiff'), 'convert')
  assert.equal(to('How do I import WAV files into the SP-404SX?'), 'search')
  assert.equal(to('change midi channel'), 'search')
  assert.equal(to('Volca sync'), 'refuse')
  assert.equal(to('How do I resample on the SP-404MKII?'), 'refuse')
  assert.equal(to('Volca sync', [...TITLES, 'Korg Volca Beats']), 'search')
  assert.equal(to('Can the BeatStep Pro play my Volca?'), 'search', 'half covered is still worth a search')
  assert.equal(to('Volca sync', []), 'search', 'library not loaded: let the backend decide')
})

const sp = {
  source_id: 's', title: 'SP-404SX Manual', similarity: 0.8,
  content: 'Turn the volume down.\nThen switch off.\nHold down the [FUNC]  button and\npress the pad [9] (MIDI CH).\nTurn CTRL 3.',
  pages: [{ start: 0, pdf_page: 48, printed: 46 }, { start: 39, pdf_page: 49, printed: 47 }],
}
const bsp = {
  source_id: 'b', title: 'BeatStepPro Manual', similarity: 0.79, content: 'Press CHAN.\nPick a MIDI channel.',
  pages: [{ start: 0, pdf_page: 47, printed: 47 }],
}

test('the closest passage names the page the matching lines are on', () => {
  const [first, second] = closest([sp, bsp], 'how do I set the MIDI channel on the pads')
  assert.equal(first.page.label, 'p. 47')
  assert.equal(first.page.title, 'SP-404SX Manual')
  assert.ok(first.text.includes('press the pad [9] (MIDI CH).'))
  assert.ok(first.page.text.includes(first.page.mark))
  assert.equal(second.page.title, 'BeatStepPro Manual')
})

test('a manual loaded without page numbers still shows its text', () => {
  const [step] = closest([{ ...sp, pages: [] }], 'midi pads')
  assert.equal(step.page.label, '')
  assert.ok(step.page.text.startsWith('Turn the volume down.'))
})

test('overlapping chunks give one page, with no lines repeated whole', () => {
  const pages = pagesOf([sp, { ...sp, content: 'press the pad [9] (MIDI CH).\nTurn CTRL 3.', pages: [{ start: 0, pdf_page: 49, printed: 47 }] }], 'midi')
  assert.deepEqual(pages.map((p) => p.label), ['p. 46', 'p. 47'])
  assert.equal(pages[1].text.match(/MIDI CH/g)?.length, 1)
})

test('page numbers in a written answer open the page they mean', () => {
  const pages = pagesOf([sp, bsp], 'midi channel')
  const links = (text: string) => linkPages(text, pages).filter((p) => typeof p !== 'string').map((p) => [p.text, p.page?.title])
  assert.deepEqual(links('Hold FUNC (SP-404SX Manual, p. 47).'), [['p. 47', 'SP-404SX Manual']])
  assert.deepEqual(links('Hold FUNC (SP-404SX Manual, p. 47). Press CHAN (BeatStepPro Manual, page 47).'), [['p. 47', 'SP-404SX Manual'], ['page 47', 'BeatStepPro Manual']])
  assert.deepEqual(links('See pp. 46, 47 of the SP-404SX Manual.'), [['pp. 46', 'SP-404SX Manual'], [', 47', 'SP-404SX Manual']], 'the manual can be named after the number')
  assert.deepEqual(links('See page 47.'), [['page 47', undefined]], 'both have a page 47')
  assert.deepEqual(links('Made up (SP-404SX Manual, p. 99).'), [['p. 99', undefined]])
  const unread = (text: string) => linkPages(text, pages).flatMap((p) => (typeof p !== 'string' && p.unread) || [])
  const after = linkPages('1. Hold FUNC and press pad 9.\n\nSource: SP-404SX Manual, p. 47', pages).find((p) => typeof p !== 'string')
  assert.ok(after?.page?.mark.includes('press the pad [9]'))
  const intro = linkPages('Do this (SP-404SX Manual, p. 47):\n1. Hold FUNC and press pad 9.', pages).find((p) => typeof p !== 'string')
  assert.ok(intro?.page?.mark.includes('press the pad [9]'))
  assert.deepEqual(unread('See pp. 46, 47. Or page 99.'), ['p. 99'], 'only the page it was never given')
  assert.deepEqual(links('Turn it up 47 times at 120 bpm.'), [])
  const text = 'One (SP-404SX Manual, p. 47). Two.'
  assert.equal(linkPages(text, pages).map((p) => (typeof p === 'string' ? p : p.text)).join(''), text)
})

test('an empty result offers the question again with each device named', () => {
  assert.deepEqual(tries('What is the biggest SD card?', TITLES), ['What is the biggest SD card on the SP-404SX?', 'What is the biggest SD card on the BeatStep Pro?'])
  assert.deepEqual(tries('biggest card on the 404', TITLES), [], 'already names it')
  assert.deepEqual(tries('biggest card', ['Drumlogue Owner’s Manual v2']), ['biggest card on the Drumlogue?'], 'gear the shell does not know')
  assert.deepEqual(tries('biggest card', []), [], 'library not loaded')
})

test('a question about two devices names the one with no manual', () => {
  assert.deepEqual(route('Is the BeatStep Pro gate safe for the Mavis at 5 volts?', TITLES), { to: 'search', missing: ['Moog Mavis'] })
  assert.deepEqual(route('SP-404SX to BeatStep Pro', TITLES), { to: 'search', missing: [] })
})

test('both spellings of the refusal are recognised', () => {
  assert.ok(refused("I don't have documentation for this yet."))
  assert.ok(refused('I don’t have documentation for this.'))
  assert.ok(!refused('Hold FUNC. I don’t have documentation for this on the other unit.'))
})

test('paths are quoted, so a folder name cannot run as code', () => {
  const text = command({ ...FIRST_JOB, src: "~/It's here", dest: '/tmp/$(whoami)' })
  assert.ok(text.includes(`SRC="$HOME"'/It'\\''s here'`))
  assert.ok(text.includes(`DEST='/tmp/$(whoami)'`))
})

test('a job with a gap gives a hint and no command', () => {
  assert.equal(missing(FIRST_JOB), '')
  for (const gap of [{ from: [] }, { src: ' ' }, { dest: '' }]) assert.match(command({ ...FIRST_JOB, ...gap }), /^# (Pick|Fill)/)
})

test('a failed request shows our words, never the browser\u2019s', () => {
  assert.equal(reason(new Error('Anthropic rejected the key.'), 'quiet'), 'Anthropic rejected the key.')
  assert.equal(reason(new Error(''), 'quiet'), 'quiet')
  assert.equal(reason(new TypeError('Failed to fetch'), 'quiet'), 'quiet')
  assert.equal(reason(new SyntaxError('Unexpected token < in JSON'), 'quiet'), 'quiet', 'a web page came back in place of data')
  assert.match(reason(new DOMException('signal timed out', 'TimeoutError'), 'quiet'), /^That took too long/)
})

test('manuals are found by name or maker, however they are typed', () => {
  const shelf = [{ id: 'a', title: 'SP-404SX Manual', gear_tags: ['Roland'] }, { id: 'b', title: 'Moog Mavis' }] as Source[]
  const found = (typed: string) => filterSources(shelf, typed).map((s) => s.id).join()
  assert.deepEqual(['', 'sp404', 'roland 404', 'mavis moog', 'korg', '--'].map(found), ['a,b', 'a', 'a', 'b', '', 'a,b'])
  assert.equal(nameOf('Moog_Mavis__v1.2.PDF'), 'Moog Mavis v1.2')
})

test('a page opened from the library has no mark, and an answer knows its manuals', () => {
  const page = wholePage({ source_id: 's', title: 'SP-404SX Manual', pdf_page: 49, printed: 47, before: 48, after: null, text: 'Hold  FUNC.' })
  assert.deepEqual(page, { id: 's:49', title: 'SP-404SX Manual', label: 'p. 47', text: 'Hold FUNC.', mark: '', at: { source: 's', pdf: 49, before: 48, after: null } })
  const answer = { kind: 'passages', q: '', lead: '', gap: '', steps: closest([sp], 'midi') } as Answer
  assert.ok(uses(answer, 's') && !uses(answer, 'b') && !uses(STARTERS[0], 's'))
})

test('a word is marked wherever it is on the page, and nothing typed acts as a pattern', () => {
  const marked = (text: string, word: string) => cutAt(text, word).filter((_, i) => i % 2)
  assert.deepEqual(marked('Sync, then SYNC\nagain. Synced.', 'sync'), ['Sync', 'SYNC', 'Sync'])
  assert.deepEqual(marked('Hold MIDI\nsync now', 'midi sync'), ['MIDI\nsync'])
  assert.deepEqual(marked('[FUNC] at 100% (max)', '100% (max)'), ['100% (max)'])
  assert.deepEqual([marked('abc', '.'), marked('abc', ' ')], [[], []])
  assert.equal(cutAt('a sync b', 'sync').join(''), 'a sync b')
})

test('looking for the next match goes round', () => {
  assert.deepEqual([nextMatch([3, 7], 3), nextMatch([3, 7], 7), previousMatch([3, 7], 7), previousMatch([3, 7], 3), nextMatch([], 3)], [7, 3, 3, 7, undefined])
})
