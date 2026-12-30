// Five starter answers written by hand, so a first visit works with no model and no backend.
// Quotes and pages were read from the BeatStep Pro manual 1.0.0 and the SP-404SX manual (printed pages).
// The steps have not been tried on the gear.

import type { Answer, Page } from './ask'

type Source = { name: string; full: string; maker: string; url: string }
type Quote = { src: 'bsp' | 'sp'; page: number; head: string; text: string }

const SOURCES: Record<Quote['src'], Source> = {
  bsp: { name: 'BeatStep Pro', maker: 'Arturia', full: 'BeatStep Pro User’s Manual 1.0', url: 'https://www.arturia.com/products/hybrid-synths/beatstep-pro/resources' },
  sp: { name: 'SP-404SX', maker: 'Roland', full: 'SP-404SX Owner’s Manual', url: 'https://www.roland.com/global/products/sp-404sx/support/' },
}

const QUOTES: Record<string, Quote> = {
  master: { src: 'bsp', page: 49, head: 'As Master', text: 'BeatStep Pro is the master clock when the INT button is lit.' },
  adapter: { src: 'bsp', page: 12, head: 'MIDI devices', text: 'Use the included adapters (1/8” TRS jack to 5-pin DIN, gray) to connect your external MIDI devices' },
  chan: { src: 'bsp', page: 45, head: 'Selecting MIDI Channels', text: 'Press and hold the CHAN button. Press one of the Step buttons.' },
  gate: { src: 'bsp', page: 52, head: 'CV/Gate specifications', text: 'Gate output has two options, each at 12 Volts' },
  spmode: { src: 'sp', page: 47, head: 'Synchronizing with another MIDI device', text: 'Hold down the [FUNC] button and press the pad [10] (MIDI SYNC).' },
  sphold: { src: 'sp', page: 47, head: 'Synchronizing with an external sequencer', text: 'While holding down the [HOLD] pad, press the pad of the pattern you want to play.' },
  spchan: { src: 'sp', page: 47, head: 'Changing the MIDI channel', text: 'Hold down the [FUNC] button and press the pad [9] (MIDI CH).' },
  spnotes: { src: 'sp', page: 47, head: 'MIDI Channel and Note Numbers', text: 'B2 / 47 (0x2F) / [A] Pad1' },
  bpm: { src: 'sp', page: 30, head: 'Changing a Sample’s BPM', text: 'Turn the [CTRL 2] (BPM) knob to change the BPM value.' },
}

const page = (id: string): Page => {
  const { src, page, head, text } = QUOTES[id]
  const { name, full, url, maker } = SOURCES[src]
  return { id, title: name, label: `p. ${page}`, heading: `${full}, ${head}`, text, mark: text, link: { url, maker } }
}

export const STARTERS: Answer[] = [
  { q: 'How do I make the SP-404SX follow the BeatStep Pro?', kind: 'answer',
    lead: 'Make the BeatStep Pro the clock and leave the SP-404SX on Auto Sync.',
    steps: [
      { text: 'BeatStep Pro: stop playback, then press [SYNC] until [INT] is lit. It is now the clock.', page: page('master') },
      { text: 'Run a MIDI cable from its MIDI out, with the gray adapter, to MIDI IN on the SP-404SX.', page: page('adapter') },
      { text: 'SP-404SX: hold [FUNC] and press pad [10]. Turn [CTRL 3] to AUt, then press [REC]. AUt is the factory setting, so it may be set already.', page: page('spmode') },
      { text: 'Light [PATTERN SELECT], hold the [HOLD] pad and press a pattern. It waits and starts with the BeatStep Pro.', page: page('sphold') },
    ],
    gap: 'Neither manual mentions the other device. The steps join two manuals.' },
  { q: 'Which notes play the SP-404SX pads from the BeatStep Pro?', kind: 'answer',
    lead: 'Bank A, pad 1 is note 47 (B2). Pads go up one note at a time from there.',
    steps: [
      { text: 'SP-404SX: hold [FUNC], press pad [9], pick a channel with [CTRL 3], then press [REC].', page: page('spchan') },
      { text: 'BeatStep Pro: pick a sequencer, hold [CHAN] and press the step button for the same channel.', page: page('chan') },
      { text: 'Play notes 47 to 58 for bank A and 59 to 70 for bank B. Banks F to J use the next channel up.', page: page('spnotes') },
    ],
    gap: 'Neither manual mentions the other device. The steps join two manuals.' },
  { q: 'Is the BeatStep Pro gate safe for my Moog Mavis?', kind: 'partial',
    lead: 'I can only answer half. The BeatStep Pro sends 12 volts. What the Mavis accepts is not in my library.',
    steps: [{ text: 'BeatStep Pro gate outputs are 12 volts, in both V-trigger and S-trigger modes.', page: page('gate') }],
    missing: ['Moog Mavis'], gap: 'No Mavis manual here. Look up its gate input limit before you patch this.' },
  { q: 'How do I change the BPM of a sample on the SP-404SX?', kind: 'answer',
    lead: 'Use the [TIME/BPM] button and the second control knob.',
    steps: [
      { text: 'Play the pad you want to change.', page: page('bpm') },
      { text: 'Press [TIME/BPM] so it lights, then turn [CTRL 2]. Left halves the value, right doubles it.', page: page('bpm') },
      { text: 'Press [TIME/BPM] again to finish.', page: page('bpm') },
    ],
    gap: 'Leave [CTRL 1] alone while you do this. It stretches the sample.' },
  { q: 'How do I save a program on the Minilogue XD?', kind: 'refusal',
    lead: 'I do not have the Minilogue XD manual, so I will not guess.', steps: [], missing: ['Minilogue XD'],
    gap: 'Try a question about the BeatStep Pro or the SP-404SX.' },
]

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
export const starter = (q: string) => STARTERS.find((x) => norm(x.q) === norm(q))
