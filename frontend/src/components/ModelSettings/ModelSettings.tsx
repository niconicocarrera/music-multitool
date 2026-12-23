import { useEffect, useState } from 'react'
import {
  finishOpenRouterSignIn, getModel, isReturningFromOpenRouter, setModel, startOpenRouterSignIn,
} from '../../lib/model'
import type { Provider } from '../../lib/model'
import './ModelSettings.css'

const PROVIDERS: Record<Provider, { label: string; example: string }> = {
  openrouter: { label: 'OpenRouter', example: 'anthropic/claude-haiku-5.5' },
  huggingface: { label: 'Hugging Face', example: 'org/model-name' },
  anthropic: { label: 'Anthropic', example: 'claude-haiku-5-5' },
  ollama: { label: 'Ollama (local)', example: 'mistral:7b' },
}

export function ModelSettings() {
  const saved = getModel()
  const [provider, setProvider] = useState<Provider>(saved?.provider ?? 'openrouter')
  const [model, setModelName] = useState(saved?.model ?? PROVIDERS.openrouter.example)
  const [key, setKey] = useState(saved?.key ?? '')
  const [status, setStatus] = useState(saved ? `Using ${saved.model}` : '')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isReturningFromOpenRouter()) return
    finishOpenRouterSignIn()
      .then((newKey) => {
        const name = PROVIDERS.openrouter.example
        setKey(newKey)
        setModel({ provider: 'openrouter', model: name, key: newKey })
        setStatus(`Connected to OpenRouter, using ${name}`)
      })
      .catch((e: Error) => setError(e.message))
  }, [])

  const needsKey = provider !== 'ollama'

  function save(e: React.FormEvent) {
    e.preventDefault()
    setModel({ provider, model: model.trim(), key: needsKey ? key.trim() : '' })
    setError('')
    setStatus(`Using ${model.trim()}`)
  }

  function clear() {
    setModel(null)
    setKey('')
    setStatus('')
  }

  return (
    <form className="model-settings" onSubmit={save}>
      <h2 className="model-settings__heading">Your model</h2>
      <p className="model-settings__sub">
        Answers are written by a model you choose and pay for directly. Your key is kept in this tab
        only and is gone when you refresh. The server uses it for each question and does not store it.
      </p>

      <label className="model-settings__field">
        Provider
        <select
          value={provider}
          onChange={(e) => {
            const next = e.target.value as Provider
            setProvider(next)
            setModelName(next === 'huggingface' ? '' : PROVIDERS[next].example)
            setKey('')
          }}
        >
          {Object.entries(PROVIDERS).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}
        </select>
      </label>

      <label className="model-settings__field">
        Model
        <input
          required
          value={model}
          placeholder={PROVIDERS[provider].example}
          onChange={(e) => setModelName(e.target.value)}
        />
      </label>

      {needsKey && (
        <label className="model-settings__field">
          API key
          <input required type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
        </label>
      )}

      <div className="model-settings__actions">
        <button type="submit" className="model-settings__button model-settings__button--primary">Use this model</button>
        {provider === 'openrouter' && (
          <button type="button" className="model-settings__button" onClick={() => void startOpenRouterSignIn()}>
            Connect OpenRouter
          </button>
        )}
        {status && <button type="button" className="model-settings__button" onClick={clear}>Clear</button>}
      </div>

      <p className="model-settings__status" role="status">{status}</p>
      {error && <p className="model-settings__error" role="alert">{error}</p>}
    </form>
  )
}
