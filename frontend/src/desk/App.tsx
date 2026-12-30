import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { askQuestion, findWord, pickAction, readManual, searchManuals, wizardActions } from '../lib/api'
import { getModel, isReturningFromOpenRouter } from '../lib/model'
import type { Source } from '../types'
import { closest, filterSources, linkPages, missingGear, nextMatch, pagesOf, reason, refused, tries, uses, wholePage, type Answer, type Found, type Kind, type Page } from './ask'
import { starter, STARTERS } from './content'
import { Desk, DeskBar, DeskCorner, DeskMover, DeskWindow } from './desk-parts'
import { fitAll, tidy, WINDOWS, wizardSpot, type Area, type Boxes, type WindowId } from './layout'
import { LibraryPanel, useLibrary } from './Library'
import { ModelPanel } from './ModelPanel'
import { AskPanel, PagePanel, TranscodePanel, type AskView } from './panels'
import { FIRST_JOB } from './transcode'
import { decide, formats, keepAsked, keepTo, type Action, type Row } from './rules'
import { Wizard, wizardInput, type Mood, type WizardProps } from './Wizard'
import './desk.css'

const TITLES: Record<WindowId, string> = { ask: 'Ask', page: 'Manual page', convert: 'DJ Transcode', library: 'Library' }
const SHORT: Record<WindowId, string> = { ask: 'Ask', page: 'Manual', convert: 'Transcode', library: 'Library' }

const HELLO = 'What are you trying to connect?'
const PICKING = 'Let me think about that.'
const LINES: Record<Kind, string> = {
  answer: 'Found it. Tap a page number to see the line I used.',
  partial: 'Careful with this one. I only have half the answer.',
  refusal: 'I came up empty on that one.',
  passages: 'Here is what the manuals say, word for word.',
  written: 'Your model wrote this. Tap a page number to check it.',
}

const OWNER_ONLY = 'Only the owner can add or remove manuals.'
const SILENT = 'The manuals are not answering right now. The starter questions still work.'
// Long enough for a server that is waking up, and for a slow model. After that the visitor can try again.
const searching = () => AbortSignal.timeout(30_000)
const picking = () => AbortSignal.timeout(25_000)
const writing = () => AbortSignal.timeout(120_000)
const refusal = (q: string, lead: string): Answer => ({ kind: 'refusal', q, lead, steps: [], gap: 'The library lists everything I can answer from.' })

function nothing(q: string, titles: string[]): Answer {
  const again = tries(q, titles)
  return again.length
    ? { ...refusal(q, 'I did not find that. It helps to name the gear:'), tries: again }
    : refusal(q, 'I did not find that in the manuals. The words may differ there, so try asking another way.')
}

/** The visitor's own model writes the answer. Without one this is search only, which costs nobody anything. */
async function answerTo(q: string, titles: string[], only?: Source): Promise<Answer> {
  const model = getModel()
  const about = only && { id: only.id, title: only.title }
  const none = () => (about ? { ...refusal(q, `I did not find that in ${about.title}.`), about } : nothing(q, titles))
  if (!model) {
    const steps = closest((await searchManuals(q, only?.id, searching())).passages, q)
    if (!steps.length) return none()
    const where = about ? about.title : 'the manuals'
    return {
      kind: 'passages', q, steps, about,
      lead: steps.length === 1 ? `This is the closest passage in ${where}.` : `These are the ${steps.length} closest passages in ${where}.`,
      gap: 'No model has read these for you, so they may miss the point.',
    }
  }
  const reply = await askQuestion(q, only?.id, writing())
  if (refused(reply.answer)) return none()
  // A saved answer comes without its passages. Search again, so its page numbers still open. If that fails, the answer still shows.
  const passages = reply.from_cache ? await searchManuals(q, only?.id, searching()).then((r) => r.passages, () => null) : reply.passages
  const pages = pagesOf(passages ?? [], q)
  const named = linkPages(reply.answer, pages).filter((p) => typeof p !== 'string')
  const opens = named.find((p) => p.page)?.page
  const unknown = [...new Set(named.flatMap((p) => p.unread ?? []))]
  const gap = !passages ? 'I could not load the pages behind this one, so look them up in the manual.'
    : unknown.length
    ? `Be careful: it named ${unknown.join(', ')}, which I did not give it.`
    : named.length ? 'Models make mistakes. Check the page before you patch anything.' : 'It named no page, so check this before you rely on it.'
  return { kind: 'written', q, about, lead: '', steps: [], gap, written: { by: reply.from_cache ? 'an earlier model run' : model.model, text: reply.answer, pages, opens } }
}

const narrow = matchMedia('(max-width: 899px)')
const watchNarrow = (fn: () => void) => {
  narrow.addEventListener('change', fn)
  return () => narrow.removeEventListener('change', fn)
}

/** `account` is who is signed in and the way out. Without a login there is none. */
export default function App({ account }: { account?: React.ReactNode }) {
  const phone = useSyncExternalStore(watchNarrow, () => narrow.matches)
  const [view, setView] = useState<AskView>({ at: 'home' })
  const [about, setAbout] = useState<Source | null>(null) // the one manual that questions are kept to
  const [choosing, setChoosing] = useState(isReturningFromOpenRouter) // the model settings are open
  const [cited, setCited] = useState(STARTERS[0].steps[0].page)
  const [turnNote, setTurnNote] = useState('')
  const [found, setFound] = useState<Found | null>(null)
  const leaf = useRef(0) // the same, for pages
  const turn = useRef(0) // a slow reply is dropped if something newer was asked
  const [job, setJob] = useState(FIRST_JOB)
  const [line, setLine] = useState(HELLO)
  const [offers, setOffers] = useState(false) // the wizard shows a button for each thing it can do
  const [actions, setActions] = useState<Row[]>([])
  const [modelPicks, setModelPicks] = useState(false) // the server lets the visitor's model pick an action
  const [open, setOpen] = useState<WindowId[]>(WINDOWS)
  // Back to front. The last one is on top, and is the tab a phone shows.
  const [stack, setStack] = useState<WindowId[]>(['library', 'convert', 'page', 'ask'])
  const [helping, setHelping] = useState<WindowId>('ask')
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
  /** The wizard speaks, and goes to the window it means. */
  const say = (words: string, at?: WindowId) => {
    setLine(words)
    setOffers(false)
    if (at) setHelping(at)
  }

  const shelf = useLibrary((title, id, list) => added.current(title, id, list))
  const library = shelf.sources
  const manuals = Array.isArray(library) ? library : []
  const model = getModel()?.model ?? ''

  // The list of actions comes from the server, so ask again once the server has answered.
  const listed = Array.isArray(library)
  useEffect(() => {
    if (listed && !actions.length) wizardActions().then((all) => { setActions(all.actions); setModelPicks(all.model_step) }, () => {}) // without it, only the buttons are missing
  }, [listed, actions.length])

  // The question that waits for a manual to be added.
  const waiting = useRef('')
  const added = useRef<(title: string, id: string, list: Source[]) => void>(() => {})
  added.current = (title, id, list) => {
    const q = waiting.current
    waiting.current = ''
    const asked = view.at === 'answer' && view.answer.q === q
    if (!q || !asked) return say(`I have read ${title}. Ask me about it.`, 'library')
    // Named in a way we do not recognise, it still answers for itself.
    const still = missingGear(q, list.map((s) => s.title)).all
    void ask(q, still ? list.find((s) => s.id === id) : undefined, list)
  }

  function cite(page: Page) {
    leaf.current++
    setFound(null) // the lines behind an answer are marked instead
    setTurnNote('')
    setCited(page)
  }

  /** Opens a page of a loaded manual. The page on screen stays if the new one does not open. */
  async function read(source: string, to?: { pdf?: number; printed?: number }): Promise<Page | null> {
    const mine = ++leaf.current
    setTurnNote('')
    if (!to) setFound(null)
    show('page')
    try {
      const page = wholePage(await readManual(source, to, searching()))
      if (mine !== leaf.current) return null
      setCited(page)
      return page
    } catch (error) {
      if (mine === leaf.current) setTurnNote(reason(error, 'That page did not open. The manual server is not answering.'))
      return null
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
    if (about?.id === id) setAbout(null)
    if (cited.at?.source === id) cite(STARTERS[0].steps[0].page)
    if (view.at !== 'answer' || !uses(view.answer, id)) return say(`${title} is gone from the library.`, 'library')
    turn.current++
    setView({ at: 'failed', q: view.answer.q, why: `That answer used ${title}, which you removed. Ask again to use what is left.` })
    say('That answer is out of date now.')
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
    // A slow answer calls the wizard back from another window.
    say(answer.written && !answer.written.opens ? 'Your model wrote this. Check it against the manual.' : LINES[answer.kind], 'ask')
  }

  /** Searches every manual, or only one. */
  async function ask(q: string, only?: Source, list = manuals) {
    const titles = list.map((s) => s.title)
    const { missing, all } = only ? { missing: [], all: false } : missingGear(q, titles)
    const known = only ? undefined : starter(q)
    const mine = ++turn.current
    show('ask')
    // A starter says which manuals are not here. Once one of them is, it is out of date.
    if (known && (!titles.length || (known.missing ?? []).every((gear) => missing.includes(gear)))) return answered(known)
    if (all) return answered({ ...refusal(q, `I do not have a manual for the ${missing[0]}, so I will not guess.`), missing })
    if (Array.isArray(library) && !list.length) {
      return answered({ ...refusal(q, 'No manuals are loaded yet, so there is nothing to search.'), gap: 'The starter questions still work.' })
    }
    setView({ at: 'busy', q })
    say('Give me a moment. I am reading.', 'ask')
    try {
      const answer = await answerTo(q, titles, only)
      if (mine !== turn.current) return
      if (library !== null && !Array.isArray(library)) void shelf.load() // the server is back
      const names = missing.join(' or the ')
      answered(names ? { ...answer, missing, gap: `I have no manual for the ${names}, so this is half the picture at best. ${answer.gap}` } : answer)
    } catch (error) {
      if (mine !== turn.current) return
      setView({ at: 'failed', q, only, why: reason(error, SILENT) })
      say('That did not work.')
    }
  }

  /** Library has to show its list before it can filter it or ask about removing. */
  function shelfReady(): boolean {
    show('library')
    if (!Array.isArray(library)) say(library === null ? 'The library is still loading. Try again in a moment.' : SILENT, 'library')
    else if (shelf.adding.at === 'busy') say('I am still adding a manual. Try again when it is done.', 'library')
    else return true
    return false
  }

  /** The only way one window sets another to work. Every action in actions.json has its place here. */
  async function run(act: Action) {
    turn.current++ // whatever was on its way is not wanted any more
    if (view.at === 'busy' && act.action !== 'ask_manuals') setView({ at: 'home' })
    switch (act.action) {
      case 'ask_manuals':
        return ask(act.question, manuals.find((s) => s.id === act.manual))
      case 'open_page': {
        const { page } = act
        const at = cited.at?.source === act.manual ? cited.at : undefined
        const step = page === 'next' ? at && (at.after === undefined ? at.pdf + 1 : at.after) : page === 'previous' ? at && (at.before === undefined ? at.pdf - 1 : at.before) : 0
        if (step === null) {
          show('page')
          return say(page === 'next' ? 'That was the last page.' : 'That was the first page.', 'page')
        }
        say('Opening it.', 'page')
        const opened = await read(act.manual, typeof page === 'number' ? (act.pdf ? { pdf: page } : { printed: page }) : step ? { pdf: step } : undefined)
        return say(opened ? `Here is ${[opened.title, opened.label].filter(Boolean).join(', ')}.` : 'That page did not open. Manual says why.', 'page')
      }
      case 'show_library':
        if (!shelfReady()) return
        shelf.setForm(null)
        shelf.setTyped(act.filter ?? '')
        return say(!act.filter ? 'These are the manuals I can answer from.' : filterSources(manuals, act.filter).length ? 'Yes, here it is.' : `I have nothing for ${act.filter}.`, 'library')
      case 'add_manual':
        if (!shelfReady()) return
        if (!shelf.canEdit) return say(OWNER_ONLY, 'library')
        shelf.setAdding({ at: 'form' })
        shelf.setForm({ file: null, title: act.name ?? '', maker: '' })
        return say('Choose the PDF, check the name, then press Add it.', 'library')
      case 'remove_manual': {
        const manual = manuals.find((s) => s.id === act.manual)
        if (!shelfReady() || !manual) return
        if (!shelf.canEdit) return say(OWNER_ONLY, 'library')
        shelf.setForm(null)
        shelf.setTyped('')
        shelf.setAsking(manual.id)
        return say(`Do you want to remove ${manual.title}? Answer in Library.`, 'library')
      }
      case 'set_transcode': {
        const next = { ...job, ...(act.from ? { from: [act.from].flat() } : {}), ...(act.to ? { to: act.to } : {}) }
        setJob(next)
        show('convert')
        return say(`DJ Transcode is set to ${formats(next.from, next.to)}. Check the folders, then copy the command.`, 'convert')
      }
      case 'connect_model':
        return setChoosing(true)
      case 'ask_back':
        say(act.question)
        return setOffers(true)
      case 'cannot':
        say('I cannot do that one. This is what I can do:')
        return setOffers(true)
    }
  }

  /** What the wizard's buttons do: the same actions, with nothing filled in. */
  function start(name: Row['name']) {
    if (name === 'ask_manuals') return askAbout(null)
    if (name === 'show_library' || name === 'add_manual' || name === 'set_transcode' || name === 'connect_model') void run({ action: name })
  }

  // A model takes a moment, and by then the windows may have changed.
  const latest = useRef(run)
  latest.current = run

  /** Every message goes here: the rules first, then the visitor's model if there is one, and else a search. */
  async function hear(message: string) {
    const only = keepTo(message, about)
    const known = !only && starter(message)
    const search: Action = { action: 'ask_manuals', question: message, manual: only?.id }
    const sure = known ? search : decide(message, { manuals, open: cited.at })
    const own = getModel()
    if (sure || !own || !modelPicks || !manuals.length) return run(sure ?? search)
    const mine = ++turn.current
    say(PICKING)
    const screen = {
      front: SHORT[front],
      last_question: view.at === 'answer' ? view.answer.q : view.at === 'failed' ? view.q : undefined,
      open_manual: cited.at?.source,
      open_page: cited.at && cited.label,
      transcode_from: job.from,
      transcode_to: job.to,
    }
    // Whatever goes wrong here, a search still helps. If the key is the problem, Ask says so.
    const picked = await pickAction(message, screen, own, picking()).catch(() => search)
    if (mine === turn.current) return latest.current(keepAsked(picked, message, manuals, only))
  }

  function askAbout(manual: Source | null) {
    turn.current++
    setAbout(manual)
    setView({ at: 'home' })
    show('ask')
    say(manual ? `What do you want to know about ${manual.title}?` : HELLO, 'ask')
    wizardInput()?.focus()
  }

  function home() {
    turn.current++
    setAbout(null)
    setView({ at: 'home' })
    say(HELLO, 'ask')
  }

  /** A question already on screen is asked again when the model behind it changes. */
  function modelDone(changed: boolean) {
    setChoosing(false)
    if (!changed) return
    say(getModel() ? `${getModel()!.model} writes the answers now.` : 'No model is connected. I show the closest passages.')
    if (view.at === 'failed') void ask(view.q, view.only)
    if (view.at === 'answer' && (view.answer.kind === 'passages' || view.answer.written)) void ask(view.answer.q, manuals.find((s) => s.id === view.answer.about?.id))
  }

  const mood: Mood = line === PICKING || view.at === 'busy' && helping === 'ask' ? 'thinking' : line === HELLO ? 'idle' : 'pointing'
  const here = manuals.find((s) => s.id === cited.at?.source)

  const panels: Record<WindowId, React.ReactNode> = {
    ask: (
      <div className="asked" ref={asked} tabIndex={-1} role="group" aria-label="Question and answer" onClickCapture={() => { pressed.current = true }}>
        <AskPanel
          view={view}
          about={about}
          cited={cited}
          model={model}
          canAdd={shelf.canEdit}
          onAsk={(q, only) => void ask(q, only)}
          onEvery={() => (view.at === 'answer' || view.at === 'failed' ? (setAbout(null), void ask(view.at === 'answer' ? view.answer.q : view.q)) : askAbout(null))}
          onCite={(page) => { cite(page); show('page') }}
          onHome={home}
          onLibrary={() => void run({ action: 'show_library' })}
          onAdd={(gear, q) => { waiting.current = q; void run({ action: 'add_manual', name: `${gear} Manual` }) }}
          onModel={() => void run({ action: 'connect_model' })}
        />
      </div>
    ),
    page: (
      <PagePanel
        page={cited}
        note={turnNote}
        found={found && found.source === cited.at?.source ? found : null}
        onFind={find}
        onTurn={(source, to) => void read(source, to)}
        onAbout={here && (() => askAbout(here))}
        onBack={phone ? () => show('ask') : undefined}
      />
    ),
    convert: <TranscodePanel job={job} onJob={setJob} />,
    library: <LibraryPanel shelf={shelf} onOpen={(id) => void read(id)} onAbout={askAbout} onRemoved={removed} account={phone ? account : undefined} />,
  }
  const wizard = {
    mood, line, model,
    offers: offers ? actions.filter((a) => a.button && (a.name !== 'add_manual' || shelf.canEdit)) : [],
    onOffer: start,
    onSay: (message: string) => void hear(message),
    onModel: () => void run({ action: 'connect_model' }),
  }
  const settings = choosing && <ModelPanel onDone={modelDone} />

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
        <Wizard {...wizard} />
        {settings}
      </Tabs>
    )
  }

  return (
    <>
    <Windows
      panels={panels}
      open={open}
      stack={stack}
      helping={helping}
      wizard={wizard}
      still={line === HELLO}
      account={account}
      onRaise={raise}
      onShow={show}
      onHide={(id) => {
        setOpen((o) => o.filter((w) => w !== id))
        setStack((s) => [id, ...s.filter((w) => w !== id)])
      }}
      onTidy={() => { setOpen(WINDOWS); raise('ask'); setHelping('ask') }}
    />
    {settings}
    </>
  )
}

type WindowsProps = {
  panels: Record<WindowId, React.ReactNode>
  open: WindowId[]
  stack: WindowId[]
  helping: WindowId
  wizard: WizardProps
  /** Nothing has happened yet. */
  still: boolean
  account?: React.ReactNode
  onRaise: (id: WindowId) => void
  onShow: (id: WindowId) => void
  onHide: (id: WindowId) => void
  onTidy: () => void
}

function Windows({ panels, open, stack, helping, wizard: said, still, account, onRaise, onShow, onHide, onTidy }: WindowsProps) {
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
  const spot = wizardSpot(boxes[helping], wizardSize, area, open.filter((id) => id !== helping).map((id) => boxes[id]))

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
              data-helped={(id === helping && said.mood !== 'idle') || undefined}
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
            {...said}
            // In place on load. It only slides once someone has done something.
            slides={!still || moved !== null}
            style={{ transform: `translate(${spot.x}px, ${spot.y}px)` }}
          />
        </Desk>
      </main>
    </>
  )
}
