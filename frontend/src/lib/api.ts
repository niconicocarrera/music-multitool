import type { QueryResponse, SearchResponse, Source, Session, Message } from '../types'
import { getModel } from './model'

// In dev, Vite proxies /api → localhost:8000
// In production, VITE_API_URL points to the deployed Railway backend
const BASE = import.meta.env.VITE_API_URL ?? '/api'

export async function askQuestion(question: string, signal?: AbortSignal): Promise<QueryResponse> {
  const own = getModel()
  const res = await fetch(`${BASE}/query`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(own?.key ? { 'X-Model-Key': own.key } : {}),
    },
    body: JSON.stringify({ question, provider: own?.provider, model: own?.model }),
    signal,
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { detail?: unknown } | null
    throw new Error(typeof body?.detail === 'string' ? body.detail : '')
  }
  return res.json()
}

/** Search only: the closest manual text. No model runs, so it costs nothing. */
export async function searchManuals(question: string, signal?: AbortSignal): Promise<SearchResponse> {
  const res = await fetch(`${BASE}/retrieve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
    signal,
  })
  if (!res.ok) throw new Error('')
  return res.json()
}

export async function listSources(signal?: AbortSignal): Promise<Source[]> {
  const res = await fetch(`${BASE}/sources`, { signal })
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
