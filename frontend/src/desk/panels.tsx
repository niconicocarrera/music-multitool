import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react'
import { cutAt, nextMatch, previousMatch, type Answer, type Found, type Kind, type Page } from './ask'
import type { Source } from '../types'
import { Catch } from './Catch'
import { STARTERS } from './content'
import { command, FROM, missing, TO, type Job, type To } from './transcode'

// Markdown is only needed once a model has written something.
const Written = lazy(() => import('./Written'))

/** Turns [FUNC] into a key cap. */
function Keys({ text }: { text: string }) {
  return text.split(/\[([^\]]+)\]/).map((part, i) =>
    i % 2 ? <kbd key={i}>{part}</kbd> : <Fragment key={i}>{part}</Fragment>
  )
}

/** Says so when a search is slow, so a wait does not look like a freeze. */
function Waiting({ model }: { model: string }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 8000)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div role="status">
      <p className="lead">{model ? `Searching the manuals, then asking ${model}.` : 'Searching the manuals.'}</p>
      {slow && <p className="gap">Still working. This is slower than usual.</p>}
    </div>
  )
}

export type AskView =
  | { at: 'home' }
  | { at: 'busy'; q: string }
  | { at: 'failed'; q: string; why: string; only?: Source }
  | { at: 'answer'; answer: Answer }

const STATUS: Record<Kind, string> = {
  answer: 'Covered by the manuals',
  partial: 'Partly covered',
  refusal: 'Not found',
  passages: 'Closest passages, not an answer',
  written: 'Written by your model',
}

type AskProps = {
  view: AskView
  /** The one manual that questions are kept to. */
  about: Source | null
  cited: Page
  /** The visitor's own model, if they connected one. */
  model: string
  /** Whether this person may add manuals. */
  canAdd: boolean
  onAsk: (q: string, only?: Source) => void
  /** The same question, or the next one, to every manual. */
  onEvery: () => void
  onCite: (page: Page) => void
  onHome: () => void
  onLibrary: () => void
  /** Adds the manual for this gear, then asks the question again. */
  onAdd: (gear: string, q: string) => void
  onModel: () => void
}

export function AskPanel({ view, about, cited, model, canAdd, onAsk, onEvery, onCite, onHome, onLibrary, onAdd, onModel }: AskProps) {
  const every = <button type="button" className="btn" onClick={onEvery}>Ask every manual</button>
  const connect = <button type="button" className="btn" onClick={onModel}>{model ? 'Change model' : 'Connect your own model'}</button>
  if (view.at === 'home' && about) {
    return (
      <>
        <p className="lead">Type your question below. I will look only in {about.title}.</p>
        <div className="row">{every}</div>
      </>
    )
  }
  if (view.at === 'home') {
    return (
      <>
        <p className="lead">Ask how two pieces of gear work together. Every step names its manual and page.</p>
        <ul className="starters">
          {STARTERS.map(({ q }) => <li key={q}><button type="button" onClick={() => onAsk(q)}>{q}</button></li>)}
        </ul>
        <p className="gap">{model ? `Other questions are answered by ${model}.` : 'Other questions show the closest passages. Connect a model to get them written up.'}</p>
        <div className="row">{connect}</div>
      </>
    )
  }
  if (view.at === 'busy' || view.at === 'failed') {
    return (
      <>
        <p className="question">{view.q}</p>
        {view.at === 'busy'
          ? <Waiting key={view.q} model={model} />
          : <p className="lead" role="alert">{view.why}</p>}
        <div className="row">
          {view.at === 'failed' && <button type="button" className="btn" onClick={() => onAsk(view.q, view.only)}>Try again</button>}
          {view.at === 'failed' && view.only && every}
          {view.at === 'failed' && model && connect}
          <button type="button" className="btn" onClick={onHome}>All questions</button>
        </div>
      </>
    )
  }
  const { answer } = view
  return (
    <>
      <p className="question">{answer.q}</p>
      <p className={`status ${answer.kind}`}>{answer.written ? `Written by ${answer.written.by}` : STATUS[answer.kind]}</p>
      {answer.lead && <p className="lead"><Keys text={answer.lead} /></p>}
      {answer.written && (
        <Catch key={answer.written.text} fallback={<div className="sheet">{answer.written.text}</div>}>
          <Suspense fallback={null}>
            <Written text={answer.written.text} pages={answer.written.pages} cited={cited} onCite={onCite} />
          </Suspense>
        </Catch>
      )}
      {answer.steps.length > 0 && (
        <ol className="steps">
          {answer.steps.map(({ text, page }, i) => (
            <li key={i}>
              <Keys text={text} />
              <button type="button" className="ref" aria-current={page.id === cited.id || undefined} onClick={() => onCite(page)}>
                {[page.title, page.label].filter(Boolean).join(', ')}
              </button>
            </li>
          ))}
        </ol>
      )}
      {answer.tries && (
        <ul className="starters">
          {answer.tries.map((q) => <li key={q}><button type="button" onClick={() => onAsk(q)}>{q}</button></li>)}
        </ul>
      )}
      <p className="gap"><Keys text={answer.gap} />{!!answer.missing?.length && !canAdd && ' Only the owner can add manuals.'}</p>
      <div className="row">
        {canAdd && answer.missing?.map((gear) => <button type="button" className="btn" key={gear} onClick={() => onAdd(gear, answer.q)}>Add the {gear} manual</button>)}
        {answer.about && every}
        <button type="button" className="btn" onClick={onHome}>All questions</button>
        {(answer.kind === 'passages' || answer.written) && connect}
        {answer.kind === 'refusal' && <button type="button" className="btn" onClick={onLibrary}>See the library</button>}
      </div>
    </>
  )
}

type PageProps = {
  page: Page
  /** Why the last page asked for did not open. */
  note: string
  /** The word being looked for, when it is in this manual. */
  found: Found | null
  onFind: (source: string, word: string) => void
  onTurn: (source: string, to: { pdf?: number; printed?: number }) => void
  /** Missing when the page is not from a loaded manual. */
  onAbout?: () => void
  onBack?: () => void
}

function matches({ word, pages }: Found, pdf: number) {
  if (!pages.length) return `“${word}” is not in this manual. Text inside pictures cannot be found.`
  const all = `“${word}” is on ${pages.length === 1 ? 'one page' : `${pages.length} pages`}.`
  const here = pages.indexOf(pdf)
  return pages.length === 1 ? all : here < 0 ? `${all} This page is not one of them.` : `${all} This is number ${here + 1}.`
}

export function PagePanel({ page, note, found, onFind, onTurn, onAbout, onBack }: PageProps) {
  const top = useRef<HTMLParagraphElement>(null)
  const mark = useRef<HTMLElement>(null)
  useEffect(() => { (mark.current ?? top.current)?.scrollIntoView({ block: 'nearest' }) }, [page, found])
  const start = page.text.indexOf(page.mark)
  const { at } = page
  return (
    <>
      <p className="where" ref={top}>{page.heading ?? page.title}{page.label && <><br />{page.label.replace(/^p\. /, 'Page ')}</>}</p>
      {at && (
        <div className="turn">
          <button type="button" className="btn" disabled={at.before === null} onClick={() => onTurn(at.source, { pdf: at.before ?? at.pdf - 1 })}>Previous</button>
          <button type="button" className="btn" disabled={at.after === null} onClick={() => onTurn(at.source, { pdf: at.after ?? at.pdf + 1 })}>Next</button>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const printed = Number(new FormData(e.currentTarget).get('page'))
              e.currentTarget.reset()
              if (printed) onTurn(at.source, { printed })
            }}
          >
            <input name="page" type="number" min="1" max="9999" required aria-label="Page number" placeholder="Page" />
            <button className="btn">Go</button>
          </form>
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault()
              onFind(at.source, String(new FormData(e.currentTarget).get('word')).trim())
            }}
          >
            <input name="word" type="search" maxLength={80} key={found?.word} defaultValue={found?.word} aria-label="Find a word in this manual" placeholder="Find a word" />
            <button className="btn">Find</button>
          </form>
        </div>
      )}
      {at && found && (
        <div className="turn">
          <p role="status">{matches(found, at.pdf)}</p>
          {found.pages.some((p) => p !== at.pdf) && (
            <>
              <button type="button" className="btn" onClick={() => onTurn(at.source, { pdf: previousMatch(found.pages, at.pdf) })}>Previous match</button>
              <button type="button" className="btn" onClick={() => onTurn(at.source, { pdf: nextMatch(found.pages, at.pdf) })}>Next match</button>
            </>
          )}
        </div>
      )}
      <p role="alert">{note}</p>
      {found
        ? (
          <div className="sheet">
            {cutAt(page.text, found.word).map((part, i) => (i % 2 ? <mark key={i} ref={i === 1 ? mark : undefined}>{part}</mark> : <Fragment key={i}><Keys text={part} /></Fragment>))}
          </div>
        )
        : page.text === page.mark
        ? <blockquote><Keys text={page.text} /></blockquote>
        : (
          <div className="sheet">
            <Keys text={page.text.slice(0, start)} />
            {page.mark && <mark ref={mark}><Keys text={page.mark} /></mark>}
            <Keys text={page.text.slice(start + page.mark.length)} />
          </div>
        )}
      {page.link
        ? <a href={page.link.url} target="_blank" rel="noopener noreferrer">Get the full manual from {page.link.maker}</a>
        : <p className="gap">Text read from the PDF, so tables and diagrams can look scrambled.</p>}
      {(onAbout || onBack) && (
        <div className="row">
          {onAbout && <button type="button" className="btn" onClick={onAbout}>Ask about this manual</button>}
          {onBack && <button type="button" className="btn" onClick={onBack}>Back to Ask</button>}
        </div>
      )}
    </>
  )
}

export function TranscodePanel({ job, onJob }: { job: Job; onJob: (job: Job) => void }) {
  const [label, setLabel] = useState('Copy command')
  const output = useRef<HTMLPreElement>(null)
  const text = command(job)
  // Any edit makes the last copy out of date.
  const update = (patch: Partial<Job>) => { setLabel('Copy command'); onJob({ ...job, ...patch }) }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setLabel('Copied')
    } catch {
      // Some browsers block the clipboard. Select the text, so one shortcut finishes the job.
      getSelection()?.selectAllChildren(output.current!)
      setLabel('Now press Cmd or Ctrl + C')
    }
  }

  return (
    <div className="transcode">
      <form onSubmit={(e) => e.preventDefault()}>
        <fieldset>
          <legend>From</legend>
          {FROM.map((f) => (
            <label className="opt" key={f}>
              <input
                type="checkbox"
                checked={job.from.includes(f)}
                onChange={(e) => update({ from: FROM.filter((x) => (x === f ? e.target.checked : job.from.includes(x))) })}
              />
              <span>{f.toUpperCase()}</span>
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>To</legend>
          {(Object.keys(TO) as To[]).map((t) => (
            <label className="opt" key={t}>
              <input type="radio" name="to" checked={job.to === t} onChange={() => update({ to: t })} />
              <span>{TO[t].label}</span>
            </label>
          ))}
        </fieldset>
        <label className="path">Folder to convert
          <input value={job.src} onChange={(e) => update({ src: e.target.value })} spellCheck={false} autoCapitalize="off" />
        </label>
        <label className="path">Put the copies in
          <input value={job.dest} onChange={(e) => update({ dest: e.target.value })} spellCheck={false} autoCapitalize="off" />
        </label>
      </form>
      <div>
        <button type="button" className="btn" disabled={!!missing(job)} aria-live="polite" onClick={copy}>
          {label}
        </button>
        <pre ref={output} tabIndex={0} aria-label="Command">{text}</pre>
        <p className="where">{TO[job.to].note} Runs in Terminal on a Mac or Linux and needs ffmpeg. Your originals stay as they are.</p>
        <a href="https://dj-transcode.pages.dev" target="_blank" rel="noopener noreferrer">Windows and more formats</a>
      </div>
    </div>
  )
}
