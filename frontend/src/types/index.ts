/** Manual text that matched a question. `pages` says where each manual page starts in `content`. */
export interface Passage {
  source_id: string
  title: string
  content: string
  pages: { start: number; pdf_page: number; printed: number | null }[]
  similarity: number
}

export interface SearchResponse {
  confidence_score: number
  low_confidence: boolean
  passages: Passage[]
}

export interface QueryResponse {
  answer: string
  confidence_score: number
  from_cache: boolean
  source_ids: string[]
  low_confidence: boolean
  /** What the answer was written from. Empty when it came from the cache. */
  passages: Passage[]
}

/** One page of a manual, rebuilt from the stored text. `before` and `after` skip pages with no text. */
export interface ManualPage {
  source_id: string
  title: string
  pdf_page: number
  printed: number | null
  before: number | null
  after: number | null
  text: string
}

export type AddStep =
  | { step: 'reading' }
  | { step: 'indexing'; done: number; of: number }
  | { step: 'ready'; source_id: string; title: string }
  | { step: 'refused'; message: string; source_id?: string | null }

export interface Source {
  id: string
  title: string
  source_type: 'pdf' | 'url' | 'text'
  tier: 'high' | 'user'
  url?: string
  filename?: string
  confidence_score: number
  flagged: boolean
  gear_tags: string[]
  created_at: string
  reviewed_at?: string
}

export interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  confidence_score?: number
  low_confidence?: boolean
  source_ids?: string[]
  from_cache?: boolean
  timestamp: Date
}

export interface Session {
  id: string
  title: string | null
  created_at: string
  updated_at: string
}

/** Who is signed in, when the server asks for it. */
export interface Person {
  email: string
  name: string
}
