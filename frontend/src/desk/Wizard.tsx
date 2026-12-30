import { useEffect, useRef, useState, type CSSProperties, type Ref } from 'react'
import type { Row } from './rules'

/** Placeholder. Swap this for Nico's own drawing. */
function WizardArt() {
  return (
    <svg className="wizard-art" viewBox="0 0 74 96" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path fill="#fff" d="M12 90c-3-18 4-34 25-35 20 0 28 16 26 35-8 3-12-3-17 0s-10 3-15 0-12 3-19 0z" />
      <path fill="#f7bfd3" d="M8 48C20 40 28 24 40 3c5 16 10 30 25 42-18 8-40 9-57 3z" />
      <path d="M22 61l1 3M44 60l1 3M28 72c4 3 9 3 13-1M24 78c4 9 20 9 22-1" />
      <path className="zap" fill="#ffe14d" d="M62 50l-8 13h8l-5 13 15-18h-8l5-8z" />
    </svg>
  )
}

/** What the drawing can show. `pointing` means it is standing at the window it just used. */
export type Mood = 'idle' | 'thinking' | 'pointing'

export type WizardProps = {
  mood: Mood
  line: string
  /** The visitor's own model, if they connected one. */
  model: string
  /** Actions to offer as buttons, when the wizard needs to say what it can do. */
  offers: Row[]
  onOffer: (name: Row['name']) => void
  onSay: (text: string) => void
  onModel: () => void
}
type Props = WizardProps & { slides?: boolean; style?: CSSProperties; ref?: Ref<HTMLElement> }

export const wizardInput = () => document.querySelector<HTMLInputElement>('.wizard input')

/** The one input for everything. It follows simple rules, so visitors need no model key. */
export function Wizard({ mood, slides, line, model, offers, onOffer, onSay, onModel, style, ref }: Props) {
  const [text, setText] = useState('')
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const summon = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return
      e.preventDefault()
      input.current?.focus()
    }
    addEventListener('keydown', summon)
    return () => removeEventListener('keydown', summon)
  }, [])

  return (
    <aside className={slides ? 'wizard slides' : 'wizard'} data-mood={mood} aria-label="Voltage wizard" style={style} ref={ref}>
      <WizardArt />
      <div className="say">
        <div className="line">
          <p aria-live="polite">{line}</p>
          <button type="button" onClick={onModel} title={model ? `Model: ${model}` : 'No model is connected'}>Model</button>
        </div>
        {offers.length > 0 && (
          <div className="offers">
            {offers.map((a) => <button key={a.name} type="button" className="btn small" onClick={() => onOffer(a.name)}>{a.button}</button>)}
          </div>
        )}
        <form onSubmit={(e) => {
          e.preventDefault()
          if (!text.trim()) return
          onSay(text.trim())
          setText('')
        }}>
          <input ref={input} aria-keyshortcuts="Meta+K Control+K" value={text} onChange={(e) => setText(e.target.value)} aria-label="Ask about your gear or a conversion" placeholder="Type a question or a job" autoComplete="off" />
          <button>Go</button>
        </form>
      </div>
    </aside>
  )
}
