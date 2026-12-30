import type { AddStep, ManualPage, Person, QueryResponse, SearchResponse, Source, Session, Message } from '../types'
import type { Action, Row } from '../desk/rules'
import { getModel, type ModelSettings } from './model'

// In dev, Vite proxies /api to localhost:8000. In the container, backend/web.py serves both at one address.
const BASE = import.meta.env.VITE_API_URL ?? '/api'

export async function askQuestion(question: string, manual?: string, signal?: AbortSignal): Promise<QueryResponse> {
  const own = getModel()
  const res = await call('/query', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(own?.key ? { 'X-Model-Key': own.key } : {}),
    },
    body: JSON.stringify({ question, manual, provider: own?.provider, model: own?.model }),
    signal,
  })
  if (!res.ok) throw await refusal(res)
  return res.json()
}

/** Fired when the server says the session is over, so the sign-in screen can come back. */
export const SIGNED_OUT = 'multi:signed-out'

async function call(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(`${BASE}${path}`, init)
  // Not every 401: a model provider that rejects a key answers with one too.
  if (res.headers.has('x-signed-out')) dispatchEvent(new Event(SIGNED_OUT))
  return res
}

/** The server's own words for what went wrong, or an empty message when it had none. */
async function refusal(res: Response): Promise<Error> {
  const body = await res.json().catch(() => null) as { detail?: unknown } | null
  // Cloud Run turns away a very large file itself, with a page of its own.
  const tooBig = res.status === 413 ? 'That file is too big for this server.' : ''
  return new Error(typeof body?.detail === 'string' ? body.detail : tooBig)
}

/** Null when no server answers. `person` is null when nobody is signed in. */
export async function serverStatus(signal?: AbortSignal): Promise<{ canEdit: boolean; login: boolean; person: Person | null } | null> {
  try {
    const res = await fetch(`${BASE}/health`, { signal })
    if (!res.ok) return null
    const health = await res.json()
    if (health.login !== true) return { canEdit: health.can_edit === true, login: false, person: null }
    const me = await fetch(`${BASE}/auth/me`, { signal })
    if (!me.ok && me.status !== 401) return null
    const person = me.ok ? await me.json() as Person & { can_edit: boolean } : null
    return { canEdit: person?.can_edit === true, login: true, person }
  } catch {
    return null
  }
}

/** What Google needs to start a sign-in. The server also sets a cookie that ties the reply to this browser. */
export async function signInConfig(): Promise<{ client_id: string; nonce: string }> {
  const res = await fetch(`${BASE}/auth/config`)
  if (!res.ok) throw await refusal(res)
  return res.json()
}

export async function signIn(credential: string): Promise<void> {
  const res = await fetch(`${BASE}/auth/google`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential }),
  })
  if (!res.ok) throw await refusal(res)
}

export async function signOut(): Promise<void> {
  const res = await fetch(`${BASE}/auth/logout`, { method: 'POST' })
  if (!res.ok) throw await refusal(res)
}

/** Adds a PDF. The server sends one line of JSON per step, and saves nothing until the last. */
export async function addManual(file: File, title: string, maker: string, onStep: (step: AddStep) => void, signal: AbortSignal): Promise<AddStep> {
  const form = new FormData()
  form.append('file', file)
  form.append('title', title)
  form.append('gear_tags', maker)
  const res = await call('/ingest/pdf/steps', { method: 'POST', body: form, signal })
  if (!res.ok || !res.body) throw await refusal(res)
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let rest = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) throw new Error('') // the connection closed before the last step
    const lines = (rest + value).split('\n')
    rest = lines.pop()!
    for (const line of lines) {
      const step = JSON.parse(line) as AddStep
      if (step.step === 'ready' || step.step === 'refused') return step
      onStep(step)
    }
  }
}

export async function removeManual(id: string): Promise<void> {
  const res = await call(`/admin/sources/${id}`, { method: 'DELETE' })
  if (!res.ok) throw await refusal(res)
}

/** One page as text: by its number in the file, by its printed number, or the first one. */
export async function readManual(id: string, at: { pdf?: number; printed?: number } = {}, signal?: AbortSignal): Promise<ManualPage> {
  const query = new URLSearchParams(Object.entries(at).map(([k, v]) => [k, String(v)]))
  const res = await call(`/sources/${id}/pages?${query}`, { signal })
  if (!res.ok) throw await refusal(res)
  return res.json()
}

/** The pages that have a word, by their number in the file. */
export async function findWord(id: string, word: string, signal?: AbortSignal): Promise<number[]> {
  const res = await call(`/sources/${id}/find?${new URLSearchParams({ word })}`, { signal })
  if (!res.ok) throw await refusal(res)
  return ((await res.json()) as { pages: number[] }).pages
}

/** What the wizard can do, from the one list the server keeps. */
export async function wizardActions(): Promise<{ actions: Row[]; model_step: boolean }> {
  const res = await call('/wizard')
  if (!res.ok) throw await refusal(res)
  return res.json()
}

/** What is on screen, for the model that picks an action. */
export type Screen = { front: string; last_question?: string; open_manual?: string; open_page?: string; transcode_from: string[]; transcode_to: string }

/** The visitor's own model picks one action. The server checks it before it comes back. */
export async function pickAction(message: string, screen: Screen, own: ModelSettings, signal: AbortSignal): Promise<Action> {
  const res = await call('/wizard/pick', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(own.key ? { 'X-Model-Key': own.key } : {}) },
    body: JSON.stringify({ message, ...screen, provider: own.provider, model: own.model }),
    signal,
  })
  if (!res.ok) throw await refusal(res)
  return res.json()
}

/** Search only: the closest manual text. No model runs, so it costs nothing. */
export async function searchManuals(question: string, manual?: string, signal?: AbortSignal): Promise<SearchResponse> {
  const res = await call('/retrieve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, manual }),
    signal,
  })
  if (!res.ok) throw await refusal(res)
  return res.json()
}

export async function listSources(signal?: AbortSignal): Promise<Source[]> {
  const res = await call('/sources', { signal })
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

export async function ingestPdf(
  file: File,
  title: string,
  gearTags: string,
): Promise<{ source_id: string; chunk_count: number }> {
  const form = new FormData()
  form.append('file', file)
  form.append('title', title)
  form.append('gear_tags', gearTags)
  const res = await fetch(`${BASE}/ingest/pdf`, { method: 'POST', body: form })
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

export async function ingestUrl(
  url: string,
  title: string,
  gearTags: string,
): Promise<{ source_id: string; chunk_count: number }> {
  const form = new FormData()
  form.append('url', url)
  form.append('title', title)
  form.append('gear_tags', gearTags)
  const res = await fetch(`${BASE}/ingest/url`, { method: 'POST', body: form })
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

export async function adminListSources(): Promise<Source[]> {
  const res = await fetch(`${BASE}/admin/sources`)
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

export async function adminPromoteSource(id: string, confidence_score: number): Promise<void> {
  const res = await fetch(`${BASE}/admin/sources/${id}/promote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confidence_score }),
  })
  if (!res.ok) throw new Error(await res.text())
}

export async function adminFlagSource(id: string, confidence_score: number): Promise<void> {
  const res = await fetch(`${BASE}/admin/sources/${id}/flag`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confidence_score }),
  })
  if (!res.ok) throw new Error(await res.text())
}

export async function adminDeleteSource(id: string): Promise<void> {
  const res = await fetch(`${BASE}/admin/sources/${id}`, { method: 'DELETE' })
  if (!res.ok) throw new Error(await res.text())
}

export async function adminUpdateScore(id: string, confidence_score: number): Promise<void> {
  const res = await fetch(`${BASE}/admin/sources/${id}/score`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confidence_score }),
  })
  if (!res.ok) throw new Error(await res.text())
}

// Sessions

export async function createSession(title?: string): Promise<Session> {
  const res = await fetch(`${BASE}/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: title ?? null }),
  })
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

export async function listSessions(): Promise<Session[]> {
  const res = await fetch(`${BASE}/sessions`)
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

export async function getSessionMessages(sessionId: string): Promise<Message[]> {
  const res = await fetch(`${BASE}/sessions/${sessionId}/messages`)
  if (!res.ok) throw new Error(await res.text())
  const rows = await res.json() as Array<Record<string, unknown>>
  return rows.map((r) => ({
    id: r.id as string,
    role: r.role as 'user' | 'assistant',
    content: r.content as string,
    confidence_score: r.confidence_score as number | undefined,
    low_confidence: r.low_confidence as boolean | undefined,
    source_ids: r.source_ids as string[] | undefined,
    from_cache: r.from_cache as boolean | undefined,
    timestamp: new Date(r.created_at as string),
  }))
}

export async function addSessionMessage(
  sessionId: string,
  msg: Pick<Message, 'role' | 'content' | 'confidence_score' | 'low_confidence' | 'source_ids' | 'from_cache'>
): Promise<void> {
  const res = await fetch(`${BASE}/sessions/${sessionId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(msg),
  })
  if (!res.ok) throw new Error(await res.text())
}

export async function updateSessionTitle(sessionId: string, title: string): Promise<void> {
  const res = await fetch(`${BASE}/sessions/${sessionId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  })
  if (!res.ok) throw new Error(await res.text())
}

export async function deleteSession(sessionId: string): Promise<void> {
  const res = await fetch(`${BASE}/sessions/${sessionId}`, { method: 'DELETE' })
  if (!res.ok) throw new Error(await res.text())
}
