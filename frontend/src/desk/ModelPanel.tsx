import { useEffect, useRef, useState } from 'react'
import { finishOpenRouterSignIn, getModel, isReturningFromOpenRouter, PROVIDERS, setModel, startOpenRouterSignIn, type Provider } from '../lib/model'
import { reason } from './ask'

/** Lets a visitor use a model they pay for. The key stays in memory and is gone on refresh. */
export function ModelPanel({ onDone }: { onDone: (changed: boolean) => void }) {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (!box.current!.open) box.current!.showModal() }, [])
  const saved = getModel()
  const [provider, setProvider] = useState<Provider>(saved?.provider ?? 'openrouter')
  const [model, setName] = useState(saved?.model ?? PROVIDERS.openrouter.example)
  const [key, setKey] = useState(saved?.key ?? '')
  const [note, setNote] = useState('')

  useEffect(() => {
    if (!isReturningFromOpenRouter()) return
    finishOpenRouterSignIn()
      .then((newKey) => { setKey(newKey); setNote('OpenRouter is connected. Check the model name, then use it.') })
      .catch((e: unknown) => setNote(reason(e, 'OpenRouter did not answer. Try signing in again.')))
  }, [])

  return (
    <dialog className="window front settings" ref={box} aria-label="Model settings" onClose={() => onDone(false)}>
    <div className="bar"><h2>Model settings</h2></div>
    <form
      className="model body"
      onSubmit={(e) => {
        e.preventDefault()
        setModel({ provider, model: model.trim(), key: provider === 'ollama' ? '' : key.trim() })
        onDone(true)
      }}
    >
      <p className="lead">Pick a model to write answers from the manuals. You pay its provider directly.</p>
      <label className="path">Provider
        <select
          value={provider}
          onChange={(e) => {
            const next = e.target.value as Provider
            setProvider(next)
            setName(next === 'huggingface' ? '' : PROVIDERS[next].example)
            setKey('')
          }}
        >
          {Object.entries(PROVIDERS).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}
        </select>
      </label>
      <label className="path">Model
        <input required value={model} placeholder={PROVIDERS[provider].example} onChange={(e) => setName(e.target.value)} spellCheck={false} autoCapitalize="off" />
      </label>
      {provider !== 'ollama' && (
        <label className="path">API key
          {/* A key is sent as a header, which cannot carry spaces or curly quotes. */}
          <input required type="password" autoComplete="off" pattern="[!-~]+" title="Letters, digits and symbols only, with no spaces. Copy the key again." value={key} onChange={(e) => setKey(e.target.value.trim())} />
        </label>
      )}
      <p className="where">Your key stays in this tab and is gone when you refresh. The server passes it on with each question and does not store it.</p>
      <p role="status">{note}</p>
      <div className="row">
        <button className="btn">Use this model</button>
        {provider === 'openrouter' && !key && <button type="button" className="btn" onClick={() => void startOpenRouterSignIn()}>Sign in with OpenRouter</button>}
        {saved && <button type="button" className="btn" onClick={() => { setModel(null); onDone(true) }}>Stop using it</button>}
        <button type="button" className="btn" onClick={() => onDone(false)}>Back</button>
      </div>
    </form>
    </dialog>
  )
}
