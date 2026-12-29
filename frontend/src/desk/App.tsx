import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { resolve, type Answer, type Kind } from './content'
import { Desk, DeskBar, DeskCorner, DeskMover, DeskWindow } from './desk-parts'
import { fitAll, tidy, WINDOWS, wizardSpot, type Area, type Boxes, type WindowId } from './layout'
import { AskPanel, LibraryPanel, PagePanel, TranscodePanel } from './panels'
import { FIRST_JOB } from './transcode'
import { Wizard } from './Wizard'
import './desk.css'

const TITLES: Record<WindowId, string> = { ask: 'Ask', page: 'Manual page', convert: 'DJ Transcode', library: 'Library' }
const SHORT: Record<WindowId, string> = { ask: 'Ask', page: 'Manual', convert: 'Transcode', library: 'Library' }
// The wizard only sits under the windows it works with. Under the others it would cover something.
type Helped = 'ask' | 'convert'

const HELLO = 'What are you trying to connect?'
const LINES: Record<Kind, string> = {
  answer: 'Found it. Tap a page number to see the line I used.',
  partial: 'Careful with this one. I only have half the answer.',
  refusal: 'That one is outside my manuals.',
  passages: 'Here is what the manuals say, word for word.',
}

const narrow = matchMedia('(max-width: 899px)')
const watchNarrow = (fn: () => void) => {
  narrow.addEventListener('change', fn)
  return () => narrow.removeEventListener('change', fn)
}

export default function App() {
  const phone = useSyncExternalStore(watchNarrow, () => narrow.matches)
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [cited, setCited] = useState('master')
  const [job, setJob] = useState(FIRST_JOB)
  const [line, setLine] = useState(HELLO)
  const [open, setOpen] = useState<WindowId[]>(WINDOWS)
  // Back to front. The last one is on top, and is the tab a phone shows.
  const [stack, setStack] = useState<WindowId[]>(['library', 'convert', 'page', 'ask'])
  const [helping, setHelping] = useState<Helped>('ask')
  const front = stack[stack.length - 1]

  const raise = (id: WindowId) => setStack((s) => (s[s.length - 1] === id ? s : [...s.filter((w) => w !== id), id]))
  const show = (id: WindowId) => {
    setOpen((o) => (o.includes(id) ? o : [...o, id]))
    raise(id)
    if (phone) scrollTo(0, 0)
  }

  function ask(q: string) {
    const result = resolve(q)
    if (result.kind === 'convert') {
      setLine('That is a job for DJ Transcode. Check the folders, then copy the command.')
      setHelping('convert')
      return show('convert')
    }
    setAnswer(result)
    if (result.steps[0]) setCited(result.steps[0].cite)
    setLine(LINES[result.kind])
    setHelping('ask')
    show('ask')
  }

  const panels: Record<WindowId, React.ReactNode> = {
    ask: (
      <AskPanel
        answer={answer}
        cited={cited}
        onAsk={ask}
        onCite={(id) => { setCited(id); show('page') }}
        onHome={() => { setAnswer(null); setLine(HELLO) }}
        onLibrary={() => show('library')}
        onModel={() => setLine('Using your own model is not connected here yet.')}
      />
    ),
    page: <PagePanel cited={cited} onBack={phone ? () => show('ask') : undefined} />,
    convert: <TranscodePanel job={job} onJob={setJob} />,
    library: <LibraryPanel />,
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
        <Wizard line={line} onSay={ask} />
      </Tabs>
    )
  }

  return (
    <Windows
      panels={panels}
      open={open}
      stack={stack}
      helping={helping}
      line={line}
      onSay={ask}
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
  line: string
  onSay: (text: string) => void
  onRaise: (id: WindowId) => void
  onShow: (id: WindowId) => void
  onHide: (id: WindowId) => void
  onTidy: () => void
}

function Windows({ panels, open, stack, helping, line, onSay, onRaise, onShow, onHide, onTidy }: WindowsProps) {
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
