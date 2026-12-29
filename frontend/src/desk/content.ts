// Sample content for the window shell. Ask is not connected to the backend yet.
// Quotes and pages were read from the BeatStep Pro manual 1.0.0 and the SP-404SX manual (printed pages).
// The steps have not been tried on the gear.

export type Source = { name: string; maker: string; full: string; url: string }
export type Passage = { src: 'bsp' | 'sp'; page: number; head: string; text: string; words: string }
export type Kind = 'answer' | 'partial' | 'refusal' | 'passages'
export type Step = { text: string; cite: string }
export type Answer = { kind: Kind; q: string; lead: string; steps: Step[]; gap: string }
export type Result = Answer | { kind: 'convert'; q: string }

export const SOURCES: Record<Passage['src'], Source> = {
  bsp: { name: 'BeatStep Pro', maker: 'Arturia', full: 'BeatStep Pro User’s Manual 1.0', url: 'https://www.arturia.com/products/hybrid-synths/beatstep-pro/resources' },
  sp: { name: 'SP-404SX', maker: 'Roland', full: 'SP-404SX Owner’s Manual', url: 'https://www.roland.com/global/products/sp-404sx/support/' },
}

export const PASSAGES: Record<string, Passage> = {
  master: { src: 'bsp', page: 49, head: 'As Master', text: 'BeatStep Pro is the master clock when the INT button is lit.', words: 'sync clock master tempo follow int' },
  clockout: { src: 'bsp', page: 49, head: 'As Master', text: 'MIDI clock messages are sent to MIDI out, USB MIDI, and the Clock output', words: 'sync clock midi out send usb' },
  adapter: { src: 'bsp', page: 12, head: 'MIDI devices', text: 'Use the included adapters (1/8” TRS jack to 5-pin DIN, gray) to connect your external MIDI devices', words: 'cable adapter connect din trs midi plug' },
  pulses: { src: 'bsp', page: 12, head: 'Clock sources/destinations', text: 'The Clock input and output can synchronize with older clock types such as 24 pulses per quarter note (ppqn)', words: 'clock pulse ppqn rate din' },
  chan: { src: 'bsp', page: 45, head: 'Selecting MIDI Channels', text: 'Press and hold the CHAN button. Press one of the Step buttons.', words: 'channel chan midi set change' },
  length: { src: 'bsp', page: 29, head: 'Sequence Length', text: 'simply hold the LST STEP button and then press the Step button that corresponds to the desired setting', words: 'length steps shorter longer sequence step last' },
  gate: { src: 'bsp', page: 52, head: 'CV/Gate specifications', text: 'Gate output has two options, each at 12 Volts', words: 'gate voltage volt volts trigger cv' },
  spmode: { src: 'sp', page: 47, head: 'Synchronizing with another MIDI device', text: 'Hold down the [FUNC] button and press the pad [10] (MIDI SYNC).', words: 'sync clock midi mode follow tempo' },
  spauto: { src: 'sp', page: 47, head: 'MIDI Sync Mode: AUt', text: 'When MIDI clock is received, the SP-404SX will automatically synchronize its own tempo to it.', words: 'sync clock tempo auto follow' },
  sphold: { src: 'sp', page: 47, head: 'Synchronizing with an external sequencer', text: 'While holding down the [HOLD] pad, press the pad of the pattern you want to play.', words: 'pattern start play hold' },
  spchan: { src: 'sp', page: 47, head: 'Changing the MIDI channel', text: 'Hold down the [FUNC] button and press the pad [9] (MIDI CH).', words: 'channel midi set change pads' },
  spnotes: { src: 'sp', page: 47, head: 'MIDI Channel and Note Numbers', text: 'B2 / 47 (0x2F) / [A] Pad1', words: 'note notes number pad pads play' },
  bpm: { src: 'sp', page: 30, head: 'Changing a Sample’s BPM', text: 'Turn the [CTRL 2] (BPM) knob to change the BPM value.', words: 'bpm tempo sample change speed' },
  poly: { src: 'sp', page: 11, head: 'How many samples can play simultaneously?', text: 'The SP-404SX can play 12 monaural samples or 6 stereo samples simultaneously.', words: 'many samples voices polyphony same time once' },
  conn: { src: 'sp', page: 49, head: 'Connectors', text: 'MIDI IN connector', words: 'connector jack input rear' },
}

export const STARTERS: Answer[] = [
  { q: 'How do I make the SP-404SX follow the BeatStep Pro?', kind: 'answer',
    lead: 'Make the BeatStep Pro the clock and leave the SP-404SX on Auto Sync.',
    steps: [
      { text: 'BeatStep Pro: stop playback, then press [SYNC] until [INT] is lit. It is now the clock.', cite: 'master' },
      { text: 'Run a MIDI cable from its MIDI out, with the gray adapter, to MIDI IN on the SP-404SX.', cite: 'adapter' },
      { text: 'SP-404SX: hold [FUNC] and press pad [10]. Turn [CTRL 3] to AUt, then press [REC]. AUt is the factory setting, so it may be set already.', cite: 'spmode' },
      { text: 'Light [PATTERN SELECT], hold the [HOLD] pad and press a pattern. It waits and starts with the BeatStep Pro.', cite: 'sphold' },
    ],
    gap: 'Neither manual mentions the other device. The steps join two manuals.' },
  { q: 'Which notes play the SP-404SX pads from the BeatStep Pro?', kind: 'answer',
    lead: 'Bank A, pad 1 is note 47 (B2). Pads go up one note at a time from there.',
    steps: [
      { text: 'SP-404SX: hold [FUNC], press pad [9], pick a channel with [CTRL 3], then press [REC].', cite: 'spchan' },
      { text: 'BeatStep Pro: pick a sequencer, hold [CHAN] and press the step button for the same channel.', cite: 'chan' },
      { text: 'Play notes 47 to 58 for bank A and 59 to 70 for bank B. Banks F to J use the next channel up.', cite: 'spnotes' },
    ],
    gap: 'Neither manual mentions the other device. The steps join two manuals.' },
  { q: 'Is the BeatStep Pro gate safe for my Moog Mavis?', kind: 'partial',
    lead: 'I can only answer half. The BeatStep Pro sends 12 volts. What the Mavis accepts is not in my library.',
    steps: [{ text: 'BeatStep Pro gate outputs are 12 volts, in both V-trigger and S-trigger modes.', cite: 'gate' }],
    gap: 'No Mavis manual here. Look up its gate input limit before you patch this.' },
  { q: 'How do I change the BPM of a sample on the SP-404SX?', kind: 'answer',
    lead: 'Use the [TIME/BPM] button and the second control knob.',
    steps: [
      { text: 'Play the pad you want to change.', cite: 'bpm' },
      { text: 'Press [TIME/BPM] so it lights, then turn [CTRL 2]. Left halves the value, right doubles it.', cite: 'bpm' },
      { text: 'Press [TIME/BPM] again to finish.', cite: 'bpm' },
    ],
    gap: 'Leave [CTRL 1] alone while you do this. It stretches the sample.' },
  { q: 'How do I save a program on the Minilogue XD?', kind: 'refusal',
    lead: 'I do not have the Minilogue XD manual, so I will not guess.', steps: [],
    gap: 'I have two manuals: BeatStep Pro and SP-404SX.' },
]

const NOT_LOADED: [RegExp, string][] = [[/mavis/i, 'Moog Mavis'], [/minilogue/i, 'Minilogue XD'], [/nts/i, 'NTS-1'], [/rd-?6/i, 'RD-6'], [/sq-?1\b/i, 'SQ-1'], [/cz/i, 'CZ-3000'], [/digitakt/i, 'Digitakt'], [/volca/i, 'Volca'], [/mk ?(2|ii)\b/i, 'SP-404MKII'], [/ableton/i, 'Ableton Live']]

export const STATUS: Record<Kind, string> = {
  answer: 'Covered by the manuals',
  partial: 'Partly covered',
  refusal: 'Not covered',
  passages: 'Closest lines, not an answer',
}

const HAVE = 'I have two manuals: BeatStep Pro and SP-404SX.'
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
const refuse = (q: string, lead: string): Answer => ({ kind: 'refusal', q, lead, steps: [], gap: HAVE })

export const cite = (id: string) => `${SOURCES[PASSAGES[id].src].name}, p. ${PASSAGES[id].page}`

/** Stand-in for the backend: a checked answer first, then the closest manual lines, then a plain no. No model. */
export function resolve(q: string): Result {
  const n = norm(q)
  const known = STARTERS.find((x) => norm(x.q) === n)
  if (known) return known
  if (/\b(flac|mp3|wav|aiff|rekordbox|cdj|convert|transcode)s?\b|dj ?ready|usb stick/i.test(q)) return { kind: 'convert', q }

  const missing = NOT_LOADED.find(([re]) => re.test(q))
  if (missing) return refuse(q, `I do not have a manual for the ${missing[1]}, so I will not guess.`)

  const bsp = /beatstep/i.test(q)
  const sp = /404/.test(q)
  const only = bsp === sp ? null : bsp ? 'bsp' : 'sp'
  const words = n.split(' ')
  const hits = Object.entries(PASSAGES)
    .filter(([, p]) => !only || p.src === only)
    .map(([id, p]) => ({ id, score: p.words.split(' ').filter((w) => words.includes(w)).length }))
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
  if (!hits.length) return refuse(q, 'Neither manual covers that, so I will not guess.')
  return {
    kind: 'passages',
    q,
    lead: hits.length === 1 ? 'This is the closest line in the manuals.' : `These are the ${hits.length} closest lines in the manuals.`,
    steps: hits.map(({ id }) => ({ text: PASSAGES[id].text, cite: id })),
    gap: 'No model has read these for you. Connect your own to get them written up as steps.',
  }
}
