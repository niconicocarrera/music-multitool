export interface QueryResponse {
  answer: string
  confidence_score: number
  from_cache: boolean
  source_ids: string[]
  low_confidence: boolean
}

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
