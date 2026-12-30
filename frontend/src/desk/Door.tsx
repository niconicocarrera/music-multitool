import { useCallback, useEffect, useRef, useState } from 'react'
import { serverStatus, signIn, signInConfig, signOut, SIGNED_OUT } from '../lib/api'
import type { Person } from '../types'
import App from './App'
import { reason } from './ask'

type GoogleId = {
  initialize: (options: { client_id: string; nonce: string; ux_mode: 'popup'; callback: (reply: { credential: string }) => void }) => void
  renderButton: (into: HTMLElement, look: { theme: 'outline'; size: 'large'; shape: 'rectangular'; text: 'signin_with'; width: number }) => void
}
declare global { interface Window { google?: { accounts: { id: GoogleId } } } }

/** Google's own sign-in script. It loads only when someone has to sign in. */
function googleScript(): Promise<GoogleId> {
  if (window.google) return Promise.resolve(window.google.accounts.id)
  return new Promise((done, failed) => {
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.onload = () => (window.google ? done(window.google.accounts.id) : failed(new Error('')))
    script.onerror = () => { script.remove(); failed(new Error('')) }
    document.head.append(script)
  })
}

type Where = 'checking' | 'out' | 'open' | Person

/** Asks for a sign-in when the server wants one. A server without login, or no server at all, opens straight away. */
export function Door() {
  const [where, setWhere] = useState<Where>('checking')
  const [note, setNote] = useState('')

  const look = useCallback(async () => {
    const server = await serverStatus(AbortSignal.timeout(20_000))
    setWhere(!server?.login ? 'open' : (server.person ?? 'out'))
  }, [])
  useEffect(() => { void look() }, [look])

  useEffect(() => {
    const out = () => { setNote('You are signed out. Sign in to carry on.'); setWhere('out') }
    addEventListener(SIGNED_OUT, out)
    return () => removeEventListener(SIGNED_OUT, out)
  }, [])

  if (where === 'checking') return <p className="opening" role="status">Opening MULTI.</p>
  if (where === 'out') return <SignIn note={note} onIn={() => { setNote(''); void look() }} />
  if (where === 'open') return <App />

  async function leave() {
    try {
      await signOut()
      setNote('')
      setWhere('out')
    } catch {
      alert('You are still signed in, because the server did not answer. Try again.')
    }
  }
  return <App account={<button type="button" className="leave" title={`Signed in as ${where.email}`} onClick={() => void leave()}>Sign out</button>} />
}

function SignIn({ note, onIn }: { note: string; onIn: () => void }) {
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  const [round, setRound] = useState(0) // each attempt needs a fresh one-time number
  const button = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let gone = false
    const start = setTimeout(async () => {
      try {
        const [google, config] = await Promise.all([googleScript(), signInConfig()])
        if (gone || !button.current) return
        google.initialize({
          client_id: config.client_id,
          nonce: config.nonce,
          ux_mode: 'popup',
          callback: async ({ credential }) => {
            setBusy(true)
            setWhy('')
            try {
              await signIn(credential)
              onIn()
            } catch (error) {
              if (gone) return
              setWhy(reason(error, 'The server did not answer. Try again.'))
              setBusy(false)
              setRound((n) => n + 1)
            }
          },
        })
        button.current.replaceChildren()
        google.renderButton(button.current, { theme: 'outline', size: 'large', shape: 'rectangular', text: 'signin_with', width: 260 })
      } catch (error) {
        if (!gone) setWhy(reason(error, 'Google sign-in did not load. Check your connection or ad blocker, then reload.'))
      }
    })
    return () => { gone = true; clearTimeout(start) }
    // onIn is new on every render, and must not restart a sign-in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round])

  return (
    <main className="door">
      <section className="window front" aria-labelledby="door-name">
        <div className="bar"><h1 id="door-name">MULTI</h1></div>
        <div className="body">
          <p className="lead">Sign in to ask your gear manuals anything.</p>
          {note && <p>{note}</p>}
          <div className="google" ref={button} />
          <p role="status">{busy ? 'Checking you in.' : ''}</p>
          <p role="alert">{why}</p>
          <p className="gap">For N_ET_WORK members. Use the Google account you share with N_ET_WORK.</p>
        </div>
      </section>
    </main>
  )
}
