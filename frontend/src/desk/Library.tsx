import { useCallback, useEffect, useRef, useState } from 'react'
import { addManual, listSources, removeManual, serverStatus } from '../lib/api'
import type { AddStep, Source } from '../types'
import { filterSources, nameOf, reason } from './ask'

/** Null while loading. 'off' when no server answers, 'failed' when it answers but cannot list the manuals. */
export type Sources = Source[] | 'off' | 'failed' | null

type Adding = { at: 'form'; why?: string; have?: string } | { at: 'busy'; text: string; part?: number }

const says = (step: AddStep): Adding =>
  step.step === 'indexing'
    ? { at: 'busy', text: step.done === step.of ? 'Saving.' : `Indexing, ${Math.round((step.done / step.of) * 100)} percent.`, part: step.done / step.of }
    : { at: 'busy', text: 'Reading the pages.' }

/** Kept outside the window, so closing it does not lose an upload. */
export function useLibrary(onAdded: (title: string, id: string, list: Source[]) => void) {
  const [sources, setSources] = useState<Sources>(null)
  const [canEdit, setCanEdit] = useState(false)
  const [form, setForm] = useState<{ file: File | null; title: string; maker: string } | null>(null)
  const [adding, setAdding] = useState<Adding>({ at: 'form' })
  const [typed, setTyped] = useState('') // what the list is filtered by
  const [asking, setAsking] = useState('') // the manual whose "Remove this?" question is open
  const upload = useRef<AbortController | null>(null)

  /** Loads the list. A list already on screen stays there while it refreshes. */
  const load = useCallback(async () => {
    setSources((s) => (Array.isArray(s) ? s : null))
    const signal = AbortSignal.timeout(30_000)
    const [server, list] = await Promise.all([serverStatus(signal), listSources(signal).catch(() => null)])
    setCanEdit(!!server?.canEdit)
    setSources(Array.isArray(list) ? list : server ? 'failed' : 'off')
    return list ?? []
  }, [])
  useEffect(() => { void load() }, [load])

  async function add() {
    if (!form?.file || upload.current) return
    const mine = (upload.current = new AbortController())
    setAdding({ at: 'busy', text: 'Sending the file.' })
    let saving = false // from here on the server finishes, even if we stop listening
    try {
      const last = await addManual(form.file, form.title.trim(), form.maker.trim(), (step) => { saving = step.step === 'indexing' && step.done === step.of; setAdding(says(step)) }, mine.signal)
      if (last.step === 'refused') { void load(); return setAdding({ at: 'form', why: last.message, have: last.source_id ?? undefined }) }
      setForm(null)
      setAdding({ at: 'form' })
      const list = await load()
      if (last.step === 'ready') onAdded(last.title, last.source_id, list)
    } catch (error) {
      setAdding({ at: 'form', why: mine.signal.aborted && !saving ? 'Stopped. Nothing was saved.' : reason(error, saving ? 'I lost touch while it was saving. Go back and check the list before you try again.' : 'The manual server stopped answering, so nothing was saved.') })
      void load()
    } finally {
      upload.current = null
    }
  }

  async function remove(source: Source) {
    await removeManual(source.id)
    setSources((s) => (Array.isArray(s) ? s.filter((x) => x.id !== source.id) : s))
  }

  return { sources, canEdit, form, setForm, adding, setAdding, typed, setTyped, asking, setAsking, load, add, remove, stop: () => upload.current?.abort() }
}

type Shelf = ReturnType<typeof useLibrary>

export function LibraryPanel({ shelf, onOpen, onAbout, onRemoved, account }: { shelf: Shelf; onOpen: (id: string) => void; onAbout: (source: Source) => void; onRemoved: (source: Source) => void; account?: React.ReactNode }) {
  const { sources, canEdit, form, setForm, adding, setAdding } = shelf
  const root = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState(false)

  const choose = (file: File | undefined) => {
    if (!file) return
    setAdding({ at: 'form' })
    // The name follows the file until someone types their own.
    setForm((f) => ({ maker: f?.maker ?? '', title: f?.title && f.title !== nameOf(f.file?.name ?? '') ? f.title : nameOf(file.name), file }))
  }
  const droppable = canEdit && Array.isArray(sources) && adding.at !== 'busy'

  return (
    <div
      className="shelf"
      ref={root}
      tabIndex={-1}
      role="group"
      aria-label="Library"
      data-over={over || undefined}
      onDragOver={(e) => { e.preventDefault(); setOver(droppable) }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (droppable) choose(e.dataTransfer.files[0]) }}
    >
      {sources === null ? <p>Loading the library.</p>
        : !Array.isArray(sources) ? (
          <>
            <p role="alert">{sources === 'off' ? 'The manual server is not running.' : 'The manual server is running, but its database did not answer.'} The starter questions still work.</p>
            <button type="button" className="btn" onClick={() => void shelf.load()}>Try again</button>
          </>
        )
        : form ? <AddForm shelf={shelf} choose={choose} onOpen={onOpen} />
        : <List shelf={shelf} sources={sources} onOpen={onOpen} onAbout={onAbout} onRemoved={(source) => { root.current?.focus({ preventScroll: true }); onRemoved(source) }} />}
      {account}
    </div>
  )
}

function List({ shelf, sources, onOpen, onAbout, onRemoved }: { shelf: Shelf; sources: Source[]; onOpen: (id: string) => void; onAbout: (source: Source) => void; onRemoved: (source: Source) => void }) {
  const { typed, setTyped, asking, setAsking } = shelf
  const [note, setNote] = useState('')
  const shown = filterSources(sources, typed)

  async function remove(source: Source) {
    setNote(`Removing ${source.title}.`)
    try {
      await shelf.remove(source)
      setNote(`${source.title} is removed.`)
      setAsking('')
      onRemoved(source)
    } catch (error) {
      setNote(reason(error, `${source.title} was not removed. Try again.`))
    }
  }

  return (
    <>
      <div className="find">
        {sources.length > 0 && <input type="search" aria-label="Find a manual" placeholder="Find a manual" value={typed} onChange={(e) => setTyped(e.target.value)} />}
        {shelf.canEdit && <button type="button" className="btn" onClick={() => shelf.setForm({ file: null, title: '', maker: '' })}>Add a manual</button>}
      </div>
      <p role="status">{note || (typed && !shown.length ? 'No manual matches that.' : '')}</p>
      <ul className="library">
        {shown.map((s) => (
          <li key={s.id}>
            <div>
              {s.source_type === 'pdf'
                ? <button type="button" className="open" onClick={() => onOpen(s.id)}>{s.title}</button>
                : <b>{s.title}</b>}
              <span>{s.gear_tags?.join(', ') || (s.source_type === 'pdf' ? 'Manual' : 'Web page or notes')}</span>
            </div>
            {asking !== s.id && <button type="button" className="btn small" aria-label={`Ask about ${s.title}`} onClick={() => onAbout(s)}>Ask about this one</button>}
            {shelf.canEdit && asking !== s.id && (
              <button type="button" className="btn small" aria-label={`Remove ${s.title}`} onClick={() => { setNote(''); setAsking(s.id) }}>Remove</button>
            )}
            {asking === s.id && (
              <div className="sure" role="group" aria-label={`Remove ${s.title}?`}>
                <p>Remove {s.title}? To get it back you would add the PDF again.</p>
                <button type="button" className="btn small" autoFocus onClick={() => setAsking('')}>Keep it</button>
                <button type="button" className="btn small" onClick={() => void remove(s)}>Remove it</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="gap">
        {sources.length ? 'Answers come only from these.' : 'Nothing is loaded yet.'}
        {!shelf.canEdit && ' Only the owner can add or remove manuals.'}
      </p>
    </>
  )
}

function AddForm({ shelf, choose, onOpen }: { shelf: Shelf; choose: (file: File | undefined) => void; onOpen: (id: string) => void }) {
  const { adding, setAdding, setForm } = shelf
  const form = shelf.form!
  const close = () => { setForm(null); setAdding({ at: 'form' }) }
  if (adding.at === 'busy') {
    return (
      <>
        <p className="lead">Adding {form.title}.</p>
        <p role="status">{adding.text}</p>
        <progress aria-label="Progress" value={adding.part} />
        <p className="gap">A long manual takes a minute or two. You can keep using the other windows.</p>
        <div className="foot"><button type="button" className="btn" onClick={shelf.stop}>Stop</button></div>
      </>
    )
  }
  const { have } = adding
  return (
    <form onSubmit={(e) => { e.preventDefault(); void shelf.add() }}>
      <label className="drop">
        <input type="file" accept=".pdf,application/pdf" autoFocus onChange={(e) => choose(e.target.files?.[0])} />
        <span>{form.file ? form.file.name : 'Choose a PDF, or drop it here'}</span>
      </label>
      <label className="path">Name
        <input required maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Moog Mavis Manual" />
      </label>
      <label className="path">Maker
        <input maxLength={80} value={form.maker} onChange={(e) => setForm({ ...form, maker: e.target.value })} placeholder="Moog" />
      </label>
      <div className="foot">
        <p role="alert">{adding.why}</p>
        <div className="row">
          <button className="btn" disabled={!form.file || !form.title.trim()}>Add it</button>
          {have && <button type="button" className="btn" onClick={() => { close(); onOpen(have) }}>Open the one I have</button>}
          <button type="button" className="btn" onClick={close}>Back</button>
        </div>
      </div>
    </form>
  )
}
