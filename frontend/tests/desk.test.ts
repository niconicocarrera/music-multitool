import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { cutAt, nextMatch, previousMatch, closest, linkPages, pagesOf, reason, refused, missingGear, tries, filterSources, nameOf, uses, wholePage } from '../src/desk/ask.ts'
import type { Answer } from '../src/desk/ask.ts'
import type { Source } from '../src/types/index.ts'
import { starter, STARTERS } from '../src/desk/content.ts'
import { decide, formats, keepAsked, keepTo, type Action, type Row } from '../src/desk/rules.ts'
import { fit, MIN, tidy, WINDOWS, wizardSpot } from '../src/desk/layout.ts'
import { command, FIRST_JOB, FROM, missing, TO } from '../src/desk/transcode.ts'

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
  const under = [{ x: 0, y: 300, width: 900, height: 250 }]
  assert.deepEqual(wizardSpot({ x: 20, y: 20, width: 400, height: 250 }, { width: 460, height: 100 }, { width: 1200, height: 700 }, under), { x: 20, y: 588 }, 'it does not cover another window')
})

test('starter questions match however they are typed, and quote their page', () => {
  assert.equal(starter('how do i make the sp404sx follow the beatstep pro'), STARTERS[0])
  for (const a of STARTERS) for (const s of a.steps) assert.ok(s.page.text && s.page.label.startsWith('p. '))
})

const TITLES = ['SP-404SX Manual', 'BeatStepPro Manual']

test('a question only about gear with no manual is not searched', () => {
  const none = (q: string, titles = TITLES) => missingGear(q, titles).all
  assert.ok(!none('change midi channel'))
  assert.ok(none('Volca sync'))
  assert.ok(none('How do I resample on the SP-404MKII?'))
  assert.ok(!none('Volca sync', [...TITLES, 'Korg Volca Beats']))
  assert.ok(!none('Can the BeatStep Pro play my Volca?'), 'half covered is still worth a search')
  assert.ok(!none('Volca sync', []), 'library not loaded: let the backend decide')
})

const shelf = [
  { id: 'sp', title: 'SP-404SX Manual', gear_tags: ['Roland'], source_type: 'pdf' },
  { id: 'bsp', title: 'BeatStepPro Manual', gear_tags: ['Arturia'], source_type: 'pdf' },
] as Source[]
const hears = (message: string, now = { manuals: shelf, open: { source: 'sp' } as { source: string } | undefined }) => decide(message, now)

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const LIST: Row[] = read('../../backend/core/actions.json')

test('the rules and the one list of actions agree', () => {
  const known: Record<Action['action'], string[]> = {
    ask_manuals: ['question', 'manual'], open_page: ['manual', 'page'], show_library: ['filter'], add_manual: ['name'], remove_manual: ['manual'],
    set_transcode: ['from', 'to'], connect_model: [], ask_back: ['question'], cannot: [],
  }
  assert.deepEqual(Object.fromEntries(LIST.map((a) => [a.name, Object.keys(a.inputs)])), known)
  const { from, to } = LIST.find((a) => a.name === 'set_transcode')!.inputs
  assert.deepEqual([from, to], [FROM, Object.keys(TO)], 'only formats the form has')
})

test('a rule never picks another action than the phrase asks for', () => {
  const picked = (read('../../eval/wizard-phrases.json') as { say: string; action: string }[]).map((p) => ({ ...p, got: hears(p.say) }))
  // This one names gear with no manual, so it goes to Ask, which offers to add it.
  const wrong = picked.filter((p) => p.got && p.got.action !== p.action && p.say !== 'I have the minilogue pdf, where does it go')
  assert.deepEqual(wrong, [])
  assert.ok(picked.filter((p) => p.got).length >= 40, 'and they cover more than half without a model')
})

test('questions about gear are left alone, whatever words they use', () => {
  for (const q of [
    'How do I remove a sample on the 404?', 'delete a pattern in the beatstep manual', 'how do I delete a sample', 'drop the tempo', 'delete track 3', 'take the sample out',
    'what does page 47 say about sync', 'open the project page', 'how do I add a pattern according to the manual', 'add a kick to the pattern', 'how do I load a sample',
    'how do I convert midi to cv', 'what WAV format does it import', 'How do I import WAV files into the SP-404SX?', 'what is a wav', 'make a new song', 'how do I use the usb port',
    'use the model knob', 'how do I change the model of the synth engine', 'how do I sync', 'turn the volume down',
  ]) assert.equal(hears(q), null, q)
})

test('a page opens only by a number that was typed, or by next and previous', () => {
  assert.deepEqual(hears('Open page 47 of the 404 manual.'), { action: 'open_page', manual: 'sp', page: 47 })
  assert.deepEqual(hears('beatstep pdf page 12'), { action: 'open_page', manual: 'bsp', page: 12, pdf: true })
  assert.deepEqual(hears('go to page 31'), { action: 'open_page', manual: 'sp', page: 31 }, 'the open manual')
  assert.deepEqual(hears('next page please'), { action: 'open_page', manual: 'sp', page: 'next' })
  assert.equal(hears('next', { manuals: shelf, open: undefined })?.action, 'ask_back')
  assert.equal(hears('go to page 31', { manuals: shelf, open: undefined })?.action, 'ask_back', 'two manuals fit')
  assert.equal(hears('go to page 31', { manuals: [], open: undefined }), null, 'Ask says why there is nothing to open')
  assert.deepEqual(hears('go to page 31', { manuals: shelf.slice(1), open: undefined }), { action: 'open_page', manual: 'bsp', page: 31 })
})

test('removing needs the word, and exactly one manual', () => {
  assert.deepEqual(hears('please delete the beatstep manual'), { action: 'remove_manual', manual: 'bsp' })
  assert.deepEqual(hears('take the 404 manual out'), { action: 'remove_manual', manual: 'sp' })
  assert.deepEqual(hears('remove the roland from my library'), { action: 'remove_manual', manual: 'sp' })
  assert.deepEqual(hears('delete the mavis manual'), { action: 'show_library', filter: 'mavis' })
  assert.deepEqual(hears('remove a manual'), { action: 'show_library' })
  const two = { manuals: [...shelf, { ...shelf[0], id: 'mk2', title: 'SP-404MKII Manual' }], open: undefined }
  assert.equal(hears('delete the 404 manual', two)?.action, 'ask_back')
})

test('a manual to add keeps its name', () => {
  assert.deepEqual(hears('I want to upload the moog mavis manual'), { action: 'add_manual', name: 'Moog Mavis Manual' })
  assert.deepEqual(hears("here's a pdf for my nts-1"), { action: 'add_manual', name: 'NTS-1 Manual' })
  assert.deepEqual(hears('add a manual'), { action: 'add_manual' })
})

test('a convert job fills in the formats that were named, and only those the form has', () => {
  const job = (q: string) => { const a = hears(q); return a?.action === 'set_transcode' ? [a.from ?? null, a.to ?? null] : a?.action }
  assert.deepEqual(job('make mp3s'), [null, 'mp3'])
  assert.deepEqual(job('how do I convert flac to aiff'), [['flac'], 'aiff'])
  assert.deepEqual(job('make aiffs out of my wav folder'), [['wav'], 'aiff'])
  assert.deepEqual(job('flac and wav to mp3'), [['flac', 'wav'], 'mp3'])
  assert.deepEqual(job('aif to 320'), [['aiff'], 'mp3'])
  assert.deepEqual(job('convert my flacs'), [['flac'], null])
  assert.equal(job('convert flac to wav'), 'ask_back')
  assert.equal(job('mp3 to aiff'), 'ask_back')
  assert.equal(formats(['flac', 'wav'], 'mp3'), 'FLAC and WAV to MP3 320')
})

test('a question stays with the chosen manual until it names other gear', () => {
  const [sp, bsp] = shelf
  assert.equal(keepTo('how do I sync', sp), sp)
  assert.equal(keepTo('how do I sync the 404', sp), sp)
  assert.equal(keepTo('how do I sync the beatstep', sp), null)
  assert.equal(keepTo('can the 404 follow the beatstep', bsp), bsp)
  assert.equal(keepTo('how do I sync', null), null)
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
  assert.deepEqual(missingGear('Is the BeatStep Pro gate safe for the Mavis at 5 volts?', TITLES), { missing: ['Moog Mavis'], all: false })
  assert.deepEqual(missingGear('SP-404SX to BeatStep Pro', TITLES), { missing: [], all: false })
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

test('a model may reword a question, but not lose what the person asked for', () => {
  const pick = { action: 'ask_manuals', question: 'how to sync', manual: 'sp' } as const
  const shelf = [{ id: 'sp', title: 'SP-404SX Manual' }, { id: 'bsp', title: 'BeatStep Pro Manual' }] as Source[]
  assert.deepEqual(keepAsked(pick, 'sync?', shelf, null), pick)
  assert.deepEqual(keepAsked(pick, 'sync?', shelf, shelf[1]), { ...pick, manual: 'bsp' }, 'the chosen manual stays')
  const both = 'sync the Mavis to the 404'
  assert.deepEqual(keepAsked(pick, both, shelf, null), { ...pick, question: both, manual: undefined }, 'so Ask can say there is no Mavis manual')
  assert.deepEqual(keepAsked({ action: 'cannot' }, both, shelf, null), { action: 'cannot' })
})
