import { Fragment, useRef, useState } from 'react'
import { cite, PASSAGES, SOURCES, STARTERS, STATUS, type Answer } from './content'
import { command, FROM, TO, type Job, type To } from './transcode'

/** Turns [FUNC] into a key cap. */
function Keys({ text }: { text: string }) {
  return text.split(/\[([^\]]+)\]/).map((part, i) =>
    i % 2 ? <kbd key={i}>{part}</kbd> : <Fragment key={i}>{part}</Fragment>
  )
}

type AskProps = {
  answer: Answer | null
  cited: string
  onAsk: (q: string) => void
  onCite: (id: string) => void
  onHome: () => void
  onLibrary: () => void
  onModel: () => void
}

export function AskPanel({ answer, cited, onAsk, onCite, onHome, onLibrary, onModel }: AskProps) {
  if (!answer) {
    return (
      <>
        <p className="lead">Ask how two pieces of gear work together. Every step names its manual and page.</p>
        <ul className="starters">
          {STARTERS.map(({ q }) => <li key={q}><button type="button" onClick={() => onAsk(q)}>{q}</button></li>)}
        </ul>
      </>
    )
  }
  return (
    <>
      <p className="question">{answer.q}</p>
      <p className={`status ${answer.kind}`}>{STATUS[answer.kind]}</p>
      <p className="lead"><Keys text={answer.lead} /></p>
      {answer.steps.length > 0 && (
        <ol className="steps">
          {answer.steps.map((step, i) => (
            <li key={i}>
              <Keys text={step.text} />
              <button type="button" className="ref" aria-current={step.cite === cited || undefined} onClick={() => onCite(step.cite)}>
                {cite(step.cite)}
              </button>
            </li>
          ))}
        </ol>
      )}
      <p className="gap"><Keys text={answer.gap} /></p>
      <div className="row">
        <button type="button" className="btn" onClick={onHome}>All questions</button>
        {answer.kind === 'passages' && <button type="button" className="btn" onClick={onModel}>Connect your own model</button>}
        {answer.kind === 'refusal' && <button type="button" className="btn" onClick={onLibrary}>See the library</button>}
      </div>
    </>
  )
}

export function PagePanel({ cited, onBack }: { cited: string; onBack?: () => void }) {
  const passage = PASSAGES[cited]
  const source = SOURCES[passage.src]
  return (
    <>
      <p className="where">{source.full}<br />Page {passage.page}, {passage.head}</p>
      <blockquote><Keys text={passage.text} /></blockquote>
      <a href={source.url} target="_blank" rel="noopener noreferrer">Get the full manual from {source.maker}</a>
      {onBack && <div className="row"><button type="button" className="btn" onClick={onBack}>Back to the answer</button></div>}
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
        <button type="button" className="btn" disabled={!job.from.length} aria-live="polite" onClick={copy}>
          {label}
        </button>
        <pre ref={output} tabIndex={0} aria-label="Command">{text}</pre>
        <p className="where">{TO[job.to].note} Runs on your computer and needs ffmpeg.</p>
      </div>
    </div>
  )
}

export function LibraryPanel() {
  return (
    <>
      <ul className="library">
        <li><b>BeatStep Pro</b>Arturia, manual 1.0</li>
        <li><b>SP-404SX</b>Roland, owner’s manual</li>
      </ul>
      <p>Two manuals so far. Anything else gets a plain no.</p>
    </>
  )
}
