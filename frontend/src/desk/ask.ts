// Turns backend results into what the Ask and Manual page windows show. No network and no React here.
import type { Passage } from '../types'

export type Kind = 'answer' | 'partial' | 'refusal' | 'passages' | 'written'
/** One manual page. `mark` is the part of `text` to highlight. */
export type Page = { id: string; title: string; label: string; heading?: string; text: string; mark: string; link?: { url: string; maker: string } }
export type Step = { text: string; page: Page }
export type Answer = { kind: Kind; q: string; lead: string; steps: Step[]; gap: string; tries?: string[]; written?: { by: string; text: string; pages: Page[]; opens?: Page } }

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const tidy = (s: string) => s.split('\n').map((l) => l.replace(/(\.\s*){4,}/g, ' … ').replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')

const COMMON = new Set('a an and are as at be but by can do does for from how i if in into is it its me my not of on or so that the then there this to use using what when where which while who why will with you your set make get need want work source sources manual'.split(' '))
const wordsOf = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !COMMON.has(w)).map((w) => w.replace(/(?<=\w{3})s$/, '')))

/** The three neighbouring lines that share the most words with the question. Rare words count for more. */
function best(text: string, about: string, among = text): { lines: string; score: number } {
  const lines = text.split('\n')
  const wanted = wordsOf(about)
  const everywhere = among.split('\n').map(wordsOf)
  const weight = new Map([...wanted].map((w) => [w, 1 / (1 + everywhere.filter((l) => l.has(w)).length)]))
  let top = { score: 0, at: 0 }
  for (let at = 0; at < lines.length; at++) {
    const seen = wordsOf(lines.slice(at, at + 3).join(' '))
    // A small bonus for the first line, so the window starts on a match and not above it.
    const first = wordsOf(lines[at])
    const score = [...weight].reduce((sum, [w, n]) => sum + (seen.has(w) ? n : 0) + (first.has(w) ? n / 10 : 0), 0)
    if (score > top.score) top = { score, at }
  }
  return { lines: lines.slice(top.at, top.at + 3).join('\n'), score: top.score }
}

/** Splits passages into manual pages, best match first. Chunks overlap, so a page can arrive in two parts. */
export function pagesOf(passages: Passage[], about: string): Page[] {
  const found = new Map<string, Page>()
  const among = passages.map((p) => tidy(p.content)).join('\n')
  for (const passage of passages) {
    const marks = passage.pages.length ? passage.pages : [{ start: 0, pdf_page: 0, printed: null }]
    marks.forEach((mark, i) => {
      const text = tidy(passage.content.slice(mark.start, marks[i + 1]?.start))
      const id = mark.pdf_page ? `${passage.source_id}:${mark.pdf_page}` : `${passage.source_id}:${passage.content.slice(0, 40)}`
      const known = found.get(id)
      if (!text || known?.text.includes(text)) return
      const label = mark.printed ? `p. ${mark.printed}` : mark.pdf_page ? `PDF page ${mark.pdf_page}` : ''
      const whole = known && !text.includes(known.text) ? `${known.text}\n…\n${text}` : text
      found.set(id, { id, title: passage.title, label, text: whole, mark: '' })
    })
  }
  return [...found.values()].map((page) => ({ ...page, mark: best(page.text, about, among).lines }))
}

/** One page per passage: the page whose lines match the question best. */
export function closest(passages: Passage[], q: string): Step[] {
  const pages = pagesOf(passages, q)
  const among = passages.map((p) => tidy(p.content)).join('\n')
  const score = new Map(pages.map((page) => [page, best(page.text, q, among).score]))
  const steps: Step[] = []
  for (const passage of passages) {
    const own = passage.pages.length
      ? pages.filter((p) => passage.pages.some((m) => p.id === `${passage.source_id}:${m.pdf_page}`))
      : pages.filter((p) => p.id.startsWith(`${passage.source_id}:${passage.content.slice(0, 40)}`))
    const page = own.sort((a, b) => score.get(b)! - score.get(a)!)[0]
    // Same printed page twice means the same page in another language of the manual. The better match wins.
    const again = steps.some((s) => s.page.title === page?.title && s.page.label === page.label)
    if (page && !again) steps.push({ text: page.mark, page })
  }
  return steps
}

/** `unread` holds the label when the model was given no such page. Without a page or a label, two manuals fit. */
export type Piece = string | { text: string; page?: Page; unread?: string }

/** Finds "p. 47" in a written answer and ties it to a page the model was given. */
export function linkPages(text: string, pages: Page[]): Piece[] {
  const pieces: Piece[] = []
  const titles = [...new Set(pages.map((p) => p.title))]
  let last = 0
  for (const match of text.matchAll(/\b(PDF page|pages?|pp?\.)\s*(\d{1,4})((?:\s*(?:,|-|\u2013|and|&)\s*(?:pp?\.\s*)?\d{1,4})*)(?!\d)/gi)) {
    // "p. 47 of the SP-404SX Manual" names its manual. Otherwise it is the last one named before the number.
    const before = text.slice(0, match.index)
    const rest = text.slice(match.index + match[0].length)
    const after = titles.find((title) => new RegExp(`^(of|in|from)(the)?${squash(title)}`).test(squash(rest.slice(0, 80))))
    const near = after ?? titles
      .map((title) => ({ title, at: squash(before).lastIndexOf(squash(title)) }))
      .filter((t) => t.at >= 0)
      .sort((a, b) => b.at - a.at)[0]?.title
    pieces.push(text.slice(last, match.index))
    const start = match.index
    let from = start
    // Highlight what this citation is for: the text since the one before it, or the steps it introduces.
    const claim = text.slice(last, start) + (/^\W*:/.test(rest) ? rest.slice(0, 600) : '')
    const numbers = [...match[0].matchAll(/\d+/g)]
    numbers.forEach((n) => {
      const end = start + n.index + n[0].length
      const label = /pdf/i.test(match[1]) ? `PDF page ${n[0]}` : `p. ${n[0]}`
      const same = pages.filter((p) => p.label === label)
      const page = near ? same.find((p) => p.title === near) : same.length === 1 ? same[0] : undefined
      pieces.push({
        text: text.slice(from, end),
        page: page && { ...page, mark: best(page.text, claim).lines },
        unread: page || (!near && same.length) ? undefined : label,
      })
      from = end
    })
    last = start + match[0].length
  }
  pieces.push(text.slice(last))
  return pieces.filter((p) => p !== '')
}

/** The model may refuse in its own words after the fixed sentence, with either apostrophe. */
export const refused = (answer: string) => /^\W*i don['’]t have documentation for this/i.test(answer)

const FORMATS = /\b(flac|mp3|wav|aiff|convert|transcode)s?\b|dj ?ready|usb stick/i
const GEAR: [RegExp, string][] = [
  [/beatstep/i, 'BeatStep Pro'], [/404(?!.{0,2}(mk|ii))/i, 'SP-404SX'], [/404.{0,2}(mk|ii)/i, 'SP-404MKII'], [/mavis/i, 'Moog Mavis'],
  [/minilogue/i, 'Minilogue XD'], [/\bnts-?1/i, 'NTS-1'], [/\brd-?6/i, 'RD-6'], [/\bsq-?1\b/i, 'SQ-1'], [/\bcz-?\d/i, 'CZ-3000'],
  [/digitakt/i, 'Digitakt'], [/volca/i, 'Volca'], [/ableton/i, 'Ableton Live'],
]

/**
 * Where a question goes. Search always returns the nearest text it has, so a question that is only about
 * gear with no manual is refused here. Gear that is not in the list above still reaches the search.
 */
export function route(q: string, titles: string[]): { to: 'convert' } | { to: 'search'; missing: string[] } | { to: 'refuse'; missing: string } {
  const named = GEAR.filter(([re]) => re.test(q))
  if (FORMATS.test(q) && !named.length) return { to: 'convert' }
  const missing = named.filter(([re]) => !titles.some((t) => re.test(t)))
  if (titles.length && missing.length && missing.length === named.length) return { to: 'refuse', missing: missing[0][1] }
  return { to: 'search', missing: titles.length ? missing.map(([, name]) => name) : [] }
}

/** The same question once per device in the library. None if it already names gear, since that would not help. */
export function tries(q: string, titles: string[]): string[] {
  const names = [...new Set(titles.map((t) => GEAR.find(([re]) => re.test(t))?.[1] ?? t.replace(/\s*((owner|user)['’]?s\s*)?manual.*$/i, '')))]
  if (GEAR.some(([re]) => re.test(q)) || names.some((name) => squash(q).includes(squash(name)))) return []
  return names.map((name) => `${q.replace(/[\s?.!]+$/, '')} on the ${name}?`)
}

/** What to tell a visitor when a request fails. Only our own messages are shown, never the browser's. */
export function reason(error: unknown, silent: string): string {
  if (!(error instanceof Error)) return silent
  if (error.name === 'TimeoutError') return 'That took too long, so I stopped waiting. Try again in a moment.'
  return (error.name === 'Error' && error.message) || silent
}
