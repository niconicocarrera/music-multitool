import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { askQuestion, findWord, readManual, searchManuals } from '../lib/api'
import { getModel, isReturningFromOpenRouter } from '../lib/model'
import { closest, linkPages, nextMatch, pagesOf, reason, refused, route, tries, uses, wholePage, type Answer, type Found, type Kind, type Page } from './ask'
import { starter, STARTERS } from './content'
import { Desk, DeskBar, DeskCorner, DeskMover, DeskWindow } from './desk-parts'
import { fitAll, tidy, WINDOWS, wizardSpot, type Area, type Boxes, type WindowId } from './layout'
import { LibraryPanel, useLibrary } from './Library'
import { AskPanel, PagePanel, TranscodePanel, type AskView } from './panels'
import { FIRST_JOB } from './transcode'
import { Wizard, type Mood } from './Wizard'
import './desk.css'

const TITLES: Record<WindowId, string> = { ask: 'Ask', page: 'Manual page', convert: 'DJ Transcode', library: 'Library' }
const SHORT: Record<WindowId, string> = { ask: 'Ask', page: 'Manual', convert: 'Transcode', library: 'Library' }
// The wizard only sits under the windows it works with. Under the others it would cover something.
type Helped = 'ask' | 'convert'

const HELLO = 'What are you trying to connect?'
const LINES: Record<Kind, string> = {
  answer: 'Found it. Tap a page number to see the line I used.',
  partial: 'Careful with this one. I only have half the answer.',
  refusal: 'I came up empty on that one.',
  passages: 'Here is what the manuals say, word for word.',
  written: 'Your model wrote this. Tap a page number to check it.',
}

const SILENT = 'The manuals are not answering right now. The starter questions still work.'
// Long enough for a server that is waking up, and for a slow model. After that the visitor can try again.
const searching = () => AbortSignal.timeout(30_000)
const writing = () => AbortSignal.timeout(120_000)
const refusal = (q: string, lead: string): Answer => ({ kind: 'refusal', q, lead, steps: [], gap: 'The library lists everything I can answer from.' })

function nothing(q: string, titles: string[]): Answer {
  const again = tries(q, titles)
  return again.length
    ? { ...refusal(q, 'I did not find that. It helps to name the gear:'), tries: again }
    : refusal(q, 'I did not find that in the manuals. The words may differ there, so try asking another way.')
}

/** The visitor's own model writes the answer. Without one this is search only, which costs nobody anything. */
async function answerTo(q: string, titles: string[]): Promise<Answer> {
  const model = getModel()
  if (!model) {
    const steps = closest((await searchManuals(q, searching())).passages, q)
    if (!steps.length) return nothing(q, titles)
    return {
      kind: 'passages', q, steps,
      lead: steps.length === 1 ? 'This is the closest passage in the manuals.' : `These are the ${steps.length} closest passages in the manuals.`,
      gap: 'No model has read these for you, so they may miss the point.',
    }
  }
  const reply = await askQuestion(q, writing())
  if (refused(reply.answer)) return nothing(q, titles)
  // A saved answer comes without its passages. Search again, so its page numbers still open. If that fails, the answer still shows.
  const passages = reply.from_cache ? await searchManuals(q, searching()).then((r) => r.passages, () => null) : reply.passages
  const pages = pagesOf(passages ?? [], q)
  const named = linkPages(reply.answer, pages).filter((p) => typeof p !== 'string')
  const opens = named.find((p) => p.page)?.page
  const unknown = [...new Set(named.flatMap((p) => p.unread ?? []))]
  const gap = !passages ? 'I could not load the pages behind this one, so look them up in the manual.'
    : unknown.length
    ? `Be careful: it named ${unknown.join(', ')}, which I did not give it.`
    : named.length ? 'Models make mistakes. Check the page before you patch anything.' : 'It named no page, so check this before you rely on it.'
  return { kind: 'written', q, lead: '', steps: [], gap, written: { by: reply.from_cache ? 'an earlier model run' : model.model, text: reply.answer, pages, opens } }
}

const narrow = matchMedia('(max-width: 899px)')
const watchNarrow = (fn: () => void) => {
  narrow.addEventListener('change', fn)
  return () => narrow.removeEventListener('change', fn)
}

/** `account` is who is signed in and the way out. Without a login there is none. */
export default function App({ account }: { account?: React.ReactNode }) {
  const phone = useSyncExternalStore(watchNarrow, () => narrow.matches)
  const [view, setView] = useState<AskView>(() => (isReturningFromOpenRouter() ? { at: 'model', q: '' } : { at: 'home' }))
  const [cited, setCited] = useState(STARTERS[0].steps[0].page)
  const [turnNote, setTurnNote] = useState('')
  const [found, setFound] = useState<Found | null>(null)
  const leaf = useRef(0) // the same, for pages
  const turn = useRef(0) // a slow reply is dropped if something newer was asked
  const [job, setJob] = useState(FIRST_JOB)
  const [line, setLine] = useState(HELLO)
  const [open, setOpen] = useState<WindowId[]>(WINDOWS)
  // Back to front. The last one is on top, and is the tab a phone shows.
  const [stack, setStack] = useState<WindowId[]>(['library', 'convert', 'page', 'ask'])
  const [helping, setHelping] = useState<Helped>('ask')
  const front = stack[stack.length - 1]

  const raise = (id: WindowId) => setStack((s) => (s[s.length - 1] === id ? s : [...s.filter((w) => w !== id), id]))
  // On a phone the button that was pressed ends up in a hidden tab, so the keyboard carries on from the tab itself.
  const switched = useRef(false)
  useEffect(() => {
    if (switched.current && !document.activeElement?.closest('.wizard')) document.querySelector<HTMLElement>('.dock [data-selected]')?.focus({ preventScroll: true })
    switched.current = false
  }, [front])
  const show = (id: WindowId) => {
    setOpen((o) => (o.includes(id) ? o : [...o, id]))
    raise(id)
    if (!phone) return
    scrollTo(0, 0)
    switched.current = true
  }

  const shelf = useLibrary((title) => {
    setLine(`I have read ${title}. Ask me about it.`)
    setHelping('ask')
  })
  const library = shelf.sources

  function cite(page: Page) {
    leaf.current++
    setFound(null) // the lines behind an answer are marked instead
    setTurnNote('')
    setCited(page)
  }

  /** Opens a page of a loaded manual. The page on screen stays if the new one does not open. */
  async function read(source: string, to?: { pdf?: number; printed?: number }) {
    const mine = ++leaf.current
    setTurnNote('')
    if (!to) setFound(null)
    show('page')
    try {
      const page = wholePage(await readManual(source, to, searching()))
      if (mine === leaf.current) setCited(page)
    } catch (error) {
      if (mine === leaf.current) setTurnNote(reason(error, 'That page did not open. The manual server is not answering.'))
    }
  }

  /** Marks a word in the open manual, and goes to the first page from here that has it. */
  async function find(source: string, word: string) {
    if (!word) return setFound(null)
    const mine = ++leaf.current
    setTurnNote('')
    try {
      const pages = await findWord(source, word, searching())
      if (mine !== leaf.current) return
      setFound({ source, word, pages })
      const here = cited.at?.source === source ? cited.at.pdf : 0
      const to = nextMatch(pages, here - 1)
      // An answer brings only part of its page, so the whole one is fetched even when it is the right one.
      if (to !== undefined && (to !== here || cited.at?.before === undefined)) await read(source, { pdf: to })
    } catch (error) {
      if (mine === leaf.current) setTurnNote(reason(error, 'I could not look for that. The manual server is not answering.'))
    }
  }

  /** Nothing on screen may go on quoting a manual that is gone. */
  function removed({ id, title }: { id: string; title: string }) {
    if (found?.source === id) setFound(null)
    if (cited.at?.source === id) cite(STARTERS[0].steps[0].page)
    if (view.at !== 'answer' || !uses(view.answer, id)) return
    turn.current++
    setView({ at: 'failed', q: view.answer.q, why: `That answer used ${title}, which you removed. Ask again to use what is left.` })
    setLine('That answer is out of date now.')
  }

  // A button in Ask often replaces itself with an answer. Without this the keyboard would start over at the top of the page.
  const asked = useRef<HTMLDivElement>(null)
  const pressed = useRef(false)
  useEffect(() => {
    if (pressed.current && document.activeElement === document.body) asked.current?.focus({ preventScroll: true })
    pressed.current = false
  }, [view])

  function answered(answer: Answer) {
    setView({ at: 'answer', answer })
    const first = answer.steps[0]?.page ?? answer.written?.opens
    if (first) cite(first)
    setLine(answer.written && !answer.written.opens ? 'Your model wrote this. Check it against the manual.' : LINES[answer.kind])
    setHelping('ask') // a slow answer calls the wizard back from another window
  }

  async function ask(q: string) {
    const titles = Array.isArray(library) ? library.map((s) => s.title) : []
    const known = starter(q)
    const way = route(q, titles)
    if (!known && way.to === 'convert') {
      setLine('That is a job for DJ Transcode. Check the folders, then copy the command.')
      setHelping('convert')
      return show('convert')
    }
    const mine = ++turn.current
    setHelping('ask')
    show('ask')
    if (known) return answered(known)
    if (way.to === 'refuse') return answered(refusal(q, `I do not have a manual for the ${way.missing}, so I will not guess.`))
    if (Array.isArray(library) && !library.length) {
      return answered({ ...refusal(q, 'No manuals are loaded yet, so there is nothing to search.'), gap: 'The starter questions still work.' })
    }
    setView({ at: 'busy', q })
    setLine('Give me a moment. I am reading.')
    try {
      const answer = await answerTo(q, titles)
      if (mine !== turn.current) return
      if (library !== null && !Array.isArray(library)) void shelf.load() // the server is back
      const missing = way.to === 'search' ? way.missing.join(' or the ') : ''
      answered(missing ? { ...answer, gap: `I have no manual for the ${missing}, so this is half the picture at best. ${answer.gap}` } : answer)
    } catch (error) {
      if (mine !== turn.current) return
      setView({ at: 'failed', q, why: reason(error, SILENT) })
      setLine('That did not work.')
    }
  }

  function home() {
    turn.current++
    setView({ at: 'home' })
    setLine(HELLO)
  }

  const mood: Mood = view.at === 'busy' && helping === 'ask' ? 'thinking' : line === HELLO ? 'idle' : 'pointing'
  const question = view.at === 'answer' ? view.answer.q : view.at === 'home' ? '' : view.q

  const panels: Record<WindowId, React.ReactNode> = {
    ask: (
      <div className="asked" ref={asked} tabIndex={-1} role="group" aria-label="Question and answer" onClickCapture={() => { pressed.current = true }}>
        <AskPanel
          view={view}
          cited={cited}
          model={getModel()?.model ?? ''}
          onAsk={ask}
          onCite={(page) => { cite(page); show('page') }}
          onHome={home}
          onLibrary={() => show('library')}
          onModel={() => { turn.current++; setView({ at: 'model', q: question }) }}
          onModelDone={() => (question ? ask(question) : home())}
        />
      </div>
    ),
    page: <PagePanel page={cited} note={turnNote} found={found && found.source === cited.at?.source ? found : null} onFind={find} onTurn={read} onBack={phone ? () => show('ask') : undefined} />,
    convert: <TranscodePanel job={job} onJob={setJob} />,
    library: <LibraryPanel shelf={shelf} onOpen={(id) => void read(id)} onRemoved={removed} account={phone ? account : undefined} />,
  }

  if (phone) {
    return (
      <Tabs className="phone" value={front} onValueChange={(id) => show(id as WindowId)}>
        <header className="top">
          <h1>MULTI</h1>
          <TabsList className="dock" aria-label="Tools">
            {WINDOWS.map((id) => <TabsTab key={id} value={id}>{SHORT[id]}</TabsTab>)}
          </TabsList>
        </header>
        <main>
          {WINDOWS.map((id) => (
            <TabsPanel className="window front" key={id} value={id}>
              <div className="bar"><h2>{TITLES[id]}</h2></div>
              <div className="body">{panels[id]}</div>
            </TabsPanel>
          ))}
        </main>
        <Wizard mood={mood} line={line} onSay={ask} />
      </Tabs>
    )
  }

  return (
    <Windows
      panels={panels}
      open={open}
      stack={stack}
      helping={helping}
      mood={mood}
      line={line}
      onSay={ask}
      account={account}
      onRaise={raise}
      onShow={show}
      onHide={(id) => {
        setOpen((o) => o.filter((w) => w !== id))
        setStack((s) => [id, ...s.filter((w) => w !== id)])
      }}
      onTidy={() => { setOpen(WINDOWS); raise('ask'); setHelping('ask') }}
    />
  )
}

type WindowsProps = {
  panels: Record<WindowId, React.ReactNode>
  open: WindowId[]
  stack: WindowId[]
  helping: Helped
  mood: Mood
  line: string
  onSay: (text: string) => void
  account?: React.ReactNode
  onRaise: (id: WindowId) => void
  onShow: (id: WindowId) => void
  onHide: (id: WindowId) => void
  onTidy: () => void
}

function Windows({ panels, open, stack, helping, mood, line, onSay, account, onRaise, onShow, onHide, onTidy }: WindowsProps) {
  const surface = useRef<HTMLDivElement>(null)
  const wizard = useRef<HTMLElement>(null)
  const dock = useRef<HTMLElement>(null)
  const [area, setArea] = useState<Area>({ width: 0, height: 0 })
  const [wizardSize, setWizardSize] = useState<Area>({ width: 460, height: 100 })
  // Null until someone moves a window. Until then the tidy layout follows the screen size.
  const [moved, setMoved] = useState<Boxes | null>(null)

  useLayoutEffect(() => {
    const measure = () => {
      const s = surface.current!
      const w = wizard.current!
      setArea({ width: s.clientWidth, height: s.clientHeight })
      setWizardSize({ width: w.offsetWidth, height: w.offsetHeight })
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(surface.current!)
    watch.observe(wizard.current!)
    return () => watch.disconnect()
  }, [])

  // Fitted on every render, so a window can never be stranded off screen.
  const boxes = moved ? fitAll(moved, area) : tidy(area)
  const front = [...stack].reverse().find((id) => open.includes(id))
  const spot = wizardSpot(boxes[helping], wizardSize, area)

  function hide(id: WindowId) {
    onHide(id)
    dock.current?.querySelector<HTMLElement>(`[data-window=${id}]`)?.focus()
  }

  return (
    <>
      <header className="top">
        <h1>MULTI</h1>
        <nav className="dock" aria-label="Windows" ref={dock}>
          {WINDOWS.map((id) => (
            <button key={id} type="button" data-window={id} aria-pressed={open.includes(id)} onClick={() => (id === front ? hide(id) : onShow(id))}>
              {SHORT[id]}
            </button>
          ))}
        </nav>
        <button type="button" className="tidy" onClick={() => { setMoved(null); onTidy() }}>Tidy windows</button>
        {account}
      </header>
      <main>
        <Desk className="desk" ref={surface} boxes={boxes} onBoxesChange={(next) => setMoved(next as Boxes)} area={area} names={TITLES}>
          {WINDOWS.filter((id) => open.includes(id)).map((id) => (
            <DeskWindow
              key={id}
              value={id}
              className={id === front ? 'window front' : 'window'}
              style={{ zIndex: stack.indexOf(id) + 1 }}
              aria-label={TITLES[id]}
              data-helped={(id === helping && mood !== 'idle') || undefined}
              onPointerDownCapture={() => onRaise(id)}
              onFocusCapture={() => onRaise(id)}
            >
              <DeskBar value={id} className="bar">
                <h2><DeskMover value={id} aria-label={`${TITLES[id]}, move with the arrow keys`}>{TITLES[id]}</DeskMover></h2>
                <button type="button" data-close className="close" aria-label={`Close ${TITLES[id]}`} onClick={() => hide(id)}>×</button>
              </DeskBar>
              <div className="body">{panels[id]}</div>
              <DeskCorner value={id} className="corner" aria-label={`Resize ${TITLES[id]}`} />
            </DeskWindow>
          ))}
          <Wizard
            ref={wizard}
            mood={mood}
            // In place on load. It only slides once someone has done something.
            slides={line !== HELLO || moved !== null}
            line={line}
            onSay={onSay}
            style={{ transform: `translate(${spot.x}px, ${spot.y}px)` }}
          />
        </Desk>
      </main>
    </>
  )
}
