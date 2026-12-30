// Turns a message into one action, by rules alone. No network, no model and no React here.
// The list of actions is backend/core/actions.json. A test checks that this file keeps to it.
import type { Source } from '../types'
import { COMMON, filterSources, GEAR, missingGear, squash } from './ask.ts'
import { TO, type From, type To } from './transcode.ts'

/** What one message can make MULTI do. `manual` is the id of a loaded manual. */
export type Action =
  | { action: 'ask_manuals'; question: string; manual?: string }
  | { action: 'open_page'; manual: string; page: number | 'next' | 'previous'; pdf?: boolean }
  | { action: 'show_library'; filter?: string }
  | { action: 'add_manual'; name?: string }
  | { action: 'remove_manual'; manual: string }
  | { action: 'set_transcode'; from?: From | From[]; to?: To }
  | { action: 'connect_model' }
  | { action: 'ask_back'; question: string }
  | { action: 'cannot' }

/** One row of actions.json. A row with a button can be started with a click. */
export type Row = { name: Action['action']; does: string; button?: string; inputs: Record<string, string | string[]>; by_rule_only?: boolean }

/** What the rules need to know about the windows. */
export type Now = { manuals: Source[]; open?: { source: string } }

const FILLER = /\b(the|my|our|a|an|in|of|from|for|on|to|at|manuals?|guide|pdf|please|page|(owner|user)['’]?s?)\b/gi
const bare = (s: string) => s.replace(FILLER, ' ').replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim()
const names = (list: Source[]) => list.map((s) => s.title).join(' or ')
const back = (question: string): Action => ({ action: 'ask_back', question })

/** The gear by its usual name when we know it, or else the words that were typed. */
const gearName = (s: string) => GEAR.find(([re]) => re.test(s))?.[1] ?? s

const FILES = /\b(files?|folders?|songs?|tracks?|tunes?|music|downloads|library of)\b/i
const FORMAT = /\b(flac|wav|aiff?|mp3)s?\b|\b320s?\b/gi
const DJ = /\b(cdjs?|rekordbox|serato|traktor|engine dj|usb stick|dj ?ready)\b/i
const CHANGE = /\b(convert\w*|transcod\w*|make|turn|chang\w*|switch|swap|prep\w*|needs?|export|rip|want|into)\b|\b(to|as) (an? )?(flac|wav|aiff?|mp3|320)/i
// The format after "to", "make" or "needs" is the one to end up with.
const TARGET = /\b(?:to|into|as|make|needs?|want)\s+(?:an?\s+|some\s+|my\s+)?(flac|wav|aiff?|mp3|320)s?\b/i
const format = (s: string) => { const f = s.toLowerCase().replace(/s$/, ''); return f === 'aif' ? 'aiff' : f === '320' ? 'mp3' : f }

function convert(said: string): Action | null {
  const named = [...new Set((said.match(FORMAT) ?? []).map(format))]
  const clear = named.length
    ? CHANGE.test(said) || !bare(said.replace(FORMAT, ''))
    : (/\b(convert\w*|transcod\w*)\b/i.test(said) && (FILES.test(said) || !bare(said.replace(/\b(convert\w*|transcod\w*)\b/gi, '')))) || (DJ.test(said) && FILES.test(said)) || /\bdj ?ready\b|\busb stick\b/i.test(said)
  if (!clear || GEAR.some(([re]) => re.test(said))) return null
  const target = format(TARGET.exec(said)?.[1] ?? '')
  const to = target || (named.includes('mp3') ? 'mp3' : named.length > 1 && named.includes('aiff') ? 'aiff' : '')
  const from = named.filter((f) => f !== to)
  if ((to && !(to in TO)) || from.includes('mp3')) return back('I can make MP3 or AIFF, from FLAC, WAV or AIFF. Which do you need?')
  // One format and no "to": "convert my flacs" names what they have.
  return { action: 'set_transcode', ...(from.length ? { from: from as From[] } : {}), ...(to ? { to: to as To } : {}) }
}

const PAGE = /\b(pdf\s+)?(?:page|pg\.?|p\.?)\s*(\d{1,4})\b/i
const TURN = /^(?:(?:go to|show(?: me)?|open|turn to)\s+)?(?:the\s+)?(next|previous|prev)(?:\s+(?:page|one))?$/i
const OPEN = /\b(open|go to|goto|show me|show|take me to|turn to|jump to|read|see|what['’]?s|what is|can you|could you)\b/gi

function openPage(said: string, { manuals, open }: Now): Action | null {
  const turn = TURN.exec(said)
  if (turn) {
    if (!open) return back('No manual is open yet. Which one should I open?')
    return { action: 'open_page', manual: open.source, page: turn[1].toLowerCase() === 'next' ? 'next' : 'previous' }
  }
  const page = PAGE.exec(said)
  if (!page) return null
  const readable = manuals.filter((s) => s.source_type === 'pdf')
  if (!readable.length) return null // Ask says why: nothing is loaded, or the server is not answering
  const which = bare(said.replace(page[0], ' ').replace(OPEN, ' '))
  const at = { page: Number(page[2]), ...(page[1] ? { pdf: true } : {}) }
  let found = which ? filterSources(readable, which) : readable.filter((s) => s.id === open?.source)
  if (!which && !found.length) found = readable
  if (which && !found.length) return null // the other words are more than the name of a manual, so this is a question
  if (found.length > 1) found = found.filter((s) => s.id === open?.source)
  if (!found.length) return back(`Which manual do you mean: ${names(readable.slice(0, 4))}?`)
  return { action: 'open_page', manual: found[0].id, ...at }
}

const REMOVE = /^(?:can you |could you |i want to |i['’]d like to )?(?:remove|delete|get rid of|take out|throw out|drop|trash|take)\s+(.+?)(\s+out)?(\s+(?:from|out of)\s+(?:the|my) library)?$/i

function remove(said: string, { manuals }: Now): Action | null {
  const [all, what, out, library] = REMOVE.exec(said) ?? []
  if (!all || /\b(in|on)\b/i.test(what) || (/^take\b(?! out)/i.test(said) && !out && !library) || !(library || /\b(manual|pdf)\b/i.test(what))) return null
  const name = bare(what)
  const found = name ? filterSources(manuals, name) : []
  if (found.length === 1) return { action: 'remove_manual', manual: found[0].id }
  if (found.length > 1) return back(`Which one should I remove: ${names(found.slice(0, 4))}?`)
  // "delete a pattern in the manual" is a question about gear. "delete the Mavis manual" is about the library.
  return !name || GEAR.some(([re]) => re.test(name)) ? { action: 'show_library', ...(name ? { filter: name } : {}) } : null
}

const ADD = /^(?:can i |could i |how (?:can|do) i |i want to |i['’]d like to |let me )?(?:add|upload|load|put|import|give you)\s+(?:in\s+)?(.*?)\s*\b(?:manual|pdf)s?(?:\s+file)?(?:\s+(?:in|here|to|into|for)\b(.*))?$/i
const HERE = /^here(?:['’]s| is)\s+(?:a|the|my)\s+(.*?)\s*(?:manual|pdf)(?:\s+(?:for|of)\s+(.+))?$/i

function add(said: string): Action | null {
  const found = ADD.exec(said) ?? HERE.exec(said)
  if (!found) return null
  const after = /^\s*(here|you|the library|my library|the app|multi|)\s*$/i.test(found[2] ?? '') ? '' : found[2]
  const name = bare(`${found[1]} ${after}`.replace(/\b(another|new|own|more|some)\b/gi, ' '))
  // "add a pattern as the manual says" is a question, and its words are not a name.
  if (name.split(' ').length > 5 || (name && /\b(as|by|with|how|says?|pattern|sample|track|step|note)\b/i.test(name))) return null
  return { action: 'add_manual', ...(name ? { name: `${gearName(name)} Manual` } : {}) }
}

const SHELF = [
  /^(?:open|show|see|go to|list)\s+(?:me\s+)?(?:(?:the|my|your|all)\s+)*(?:library|manuals|shelf)$/i,
  /^(?:what|which)\s+(?:manuals|devices|gear|synths)\s+(?:do you have|have you got|do you know|can you answer from|are (?:you )?(?:loaded|there|in here|in the library))(?:\s+(?:with|loaded))?$/i,
  /^list everything you can answer from$/i,
]
const HAVE = [
  /^(?:do you have|have you got|is there)\s+(?:anything|something|a manual|the manual)\s+(?:on|for|about)\s+(.+)$/i,
  /^(?:do you have|have you got|is there|is)\s+(?:a|an|the|my)\s+(.+?)\s+manual(?:\s+(?:in here|loaded|there|in the library))?$/i,
]

function library(said: string): Action | null {
  if (SHELF.some((re) => re.test(said))) return { action: 'show_library' }
  const what = HAVE.map((re) => re.exec(said)?.[1]).find(Boolean)
  return what && what.split(' ').length <= 5 ? { action: 'show_library', filter: bare(what) } : null
}

const MODEL = /\b(api key|ai key|openrouter|open router|hugging ?face|ollama)\b|^(change|switch|swap|connect|disconnect|use|pick|set up)\s+((to|a|an|the|my|own|other|another|different|new|ai|language)\s+)*model$|\bmodel settings\b/i
const VAGUE = new Set('help huh what thing things stuff something one better fix sort do it that this out please ok okay yes no hi hello hey go more again um hm hmm'.split(' '))

/** The action a rule is sure about, or null when it takes a model, or a search, to tell. */
export function decide(message: string, now: Now): Action | null {
  const said = message.trim().replace(/[\s?.!]+$/, '').replace(/^please\s+|,?\s+please$/gi, '')
  if (MODEL.test(said) && !GEAR.some(([re]) => re.test(said))) return { action: 'connect_model' }
  const words = said.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const rule = openPage(said, now) ?? remove(said, now) ?? add(said) ?? library(said)
  if (rule) return rule
  if (words.length <= 6 && words.every((w) => VAGUE.has(w) || COMMON.has(w))) return back('Tell me a bit more. What gear is it, or what should I do?')
  const job = convert(said)
  if (job) return job
  const titles = now.manuals.map((s) => s.title)
  return missingGear(said, titles).all ? { action: 'ask_manuals', question: message.trim() } : null
}

/** The manual a question stays with, unless it names other gear. */
export const keepTo = (question: string, about: Source | null): Source | null => {
  const named = GEAR.filter(([re]) => re.test(question))
  return about && named.length && !named.some(([re]) => re.test(about.title)) && !squash(question).includes(squash(bare(about.title))) ? null : about
}

/** A model may reword a question, but it may not lose gear that has no manual, or the manual the person chose. */
export function keepAsked(act: Action, message: string, manuals: Source[], only: Source | null): Action {
  if (act.action !== 'ask_manuals') return act
  const missing = missingGear(message, manuals.map((s) => s.title)).missing.length > 0
  return { action: 'ask_manuals', question: missing ? message : act.question, manual: only?.id ?? (missing ? undefined : act.manual) }
}

/** "FLAC and WAV to MP3 320" */
export const formats = (from: From[], to: To) => `${from.map((f) => f.toUpperCase()).join(' and ') || 'nothing yet'} to ${TO[to].label}`
