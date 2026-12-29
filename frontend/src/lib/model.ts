// The caller's own model. The key lives in memory only and is gone on refresh: OpenRouter advises
// against localStorage and sessionStorage, because any script on the page can read those.

export type Provider = 'openrouter' | 'huggingface' | 'anthropic' | 'ollama'

export interface ModelSettings {
  provider: Provider
  model: string
  key: string
}

export const PROVIDERS: Record<Provider, { label: string; example: string }> = {
  openrouter: { label: 'OpenRouter', example: 'anthropic/claude-haiku-5.5' },
  huggingface: { label: 'Hugging Face', example: 'org/model-name' },
  anthropic: { label: 'Anthropic', example: 'claude-haiku-5-5' },
  ollama: { label: 'Ollama (local)', example: 'mistral:7b' },
}

let current: ModelSettings | null = null

export const getModel = () => current
export const setModel = (settings: ModelSettings | null) => { current = settings }

const VERIFIER_KEY = 'mmt_openrouter_verifier'

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export async function startOpenRouterSignIn() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  // The verifier has to survive the redirect. It is single use and removed on return.
  sessionStorage.setItem(VERIFIER_KEY, verifier)
  const params = new URLSearchParams({
    callback_url: window.location.origin + window.location.pathname,
    code_challenge: base64url(new Uint8Array(digest)),
    code_challenge_method: 'S256',
    key_label: 'MULTI',
    limit: '5',
  })
  window.location.assign(`https://openrouter.ai/auth?${params}`)
}

export const isReturningFromOpenRouter = () =>
  sessionStorage.getItem(VERIFIER_KEY) !== null &&
  new URLSearchParams(window.location.search).has('code')

let exchange: Promise<string> | null = null

// One exchange per page load. React StrictMode runs effects twice, and a code works only once.
export function finishOpenRouterSignIn(): Promise<string> {
  exchange ??= (async () => {
    const code = new URLSearchParams(window.location.search).get('code')
    const verifier = sessionStorage.getItem(VERIFIER_KEY)
    sessionStorage.removeItem(VERIFIER_KEY)
    window.history.replaceState(null, '', window.location.pathname)
    const res = await fetch('https://openrouter.ai/api/v1/auth/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
    })
    if (!res.ok) throw new Error('OpenRouter did not finish the sign-in. Try again.')
    return ((await res.json()) as { key: string }).key
  })()
  return exchange
}
