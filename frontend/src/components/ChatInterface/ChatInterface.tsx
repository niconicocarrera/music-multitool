import { useState, useRef, useEffect, useCallback } from 'react'
import { AnswerRenderer } from './AnswerRenderer'
import { askQuestion, createSession, getSessionMessages, addSessionMessage, updateSessionTitle } from '../../lib/api'
import type { Message } from '../../types'
import './ChatInterface.css'

const SESSION_KEY = 'mmt_session_id'

interface Props {
  sessionId: string | null
  onSessionCreated: (id: string, title: string) => void
  deviceFilters?: string[]
  onClearFilter?: (device?: string) => void
}

export function ChatInterface({ sessionId, onSessionCreated, deviceFilters = [], onClearFilter }: Props) {
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [hydrating, setHydrating] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // Load messages when session changes
  useEffect(() => {
    if (!sessionId) { setMessages([]); return }
    setHydrating(true)
    getSessionMessages(sessionId)
      .then(setMessages)
      .catch(() => {
        // Table doesn't exist yet: clear stale session ID
        localStorage.removeItem(SESSION_KEY)
        setMessages([])
      })
      .finally(() => setHydrating(false))
  }, [sessionId])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const submit = useCallback(async () => {
    const question = input.trim()
    if (!question || loading) return

    const prefix = deviceFilters.length > 0
      ? deviceFilters.map((d) => `[${d}]`).join(' ') + ' '
      : ''
    const fullQuestion = prefix + question

    // Create session on first message if none exists
    let sid = sessionId
    if (!sid) {
      try {
        const session = await createSession(question.slice(0, 60))
        sid = session.id
        localStorage.setItem(SESSION_KEY, sid)
        onSessionCreated(sid, session.title ?? question.slice(0, 60))
      } catch {
        // Sessions table not yet created: continue without persistence
      }
    }

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: question,
      timestamp: new Date(),
    }
    setMessages((m) => [...m, userMsg])
    setInput('')
    setLoading(true)

    // Save user message (non-blocking, best-effort)
    if (sid) {
      void addSessionMessage(sid, { role: 'user', content: question }).catch(() => {})
      if (messages.length === 0) {
        void updateSessionTitle(sid, question.slice(0, 60)).catch(() => {})
      }
    }

    try {
      const result = await askQuestion(fullQuestion)
      const assistantMsg: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: result.answer,
        confidence_score: result.confidence_score,
        low_confidence: result.low_confidence,
        source_ids: result.source_ids,
        from_cache: result.from_cache,
        timestamp: new Date(),
      }
      setMessages((m) => [...m, assistantMsg])
      if (sid) {
        void addSessionMessage(sid, {
          role: 'assistant',
          content: result.answer,
          confidence_score: result.confidence_score,
          low_confidence: result.low_confidence,
          source_ids: result.source_ids,
          from_cache: result.from_cache,
        }).catch(() => {})
      }
    } catch (error) {
      const errorMsg: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: error instanceof Error && error.message
          ? `${error.message} You can change your model under Model.`
          : 'Something went wrong. Check that the backend is running and try again.',
        confidence_score: 0,
        low_confidence: true,
        source_ids: [],
        timestamp: new Date(),
      }
      setMessages((m) => [...m, errorMsg])
    } finally {
      setLoading(false)
    }
  }, [input, loading, deviceFilters, sessionId, messages.length, onSessionCreated])

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void submit()
    }
  }

  return (
    <div className="chat">
      <div className="chat__messages">
        {hydrating && (
          <div className="chat__empty">
            <p className="chat__empty-sub">Loading conversation...</p>
          </div>
        )}

        {!hydrating && messages.length === 0 && (
          <div className="chat__empty">
            <p className="chat__empty-title">Ask anything about your gear</p>
            <p className="chat__empty-sub">
              MIDI routing, signal flow, DAW setup, hardware troubleshooting. Try it.
            </p>
            <div className="chat__suggestions">
              {[
                'How do I route the Beat Step Pro to the SP-404 SX via MIDI?',
                'What CC numbers control the SP-404 SX pad parameters?',
                'How do I sync Ableton Live to external MIDI clock?',
              ].map((s) => (
                <button
                  key={s}
                  className="chat__suggestion"
                  onClick={() => { setInput(s); textareaRef.current?.focus() }}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <AnswerRenderer key={msg.id} message={msg} />
        ))}

        {loading && (
          <div className="chat__loading">
            <span /><span /><span />
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="chat__input-area">
        {deviceFilters.length > 0 && (
          <div className="chat__filter-chips">
            {deviceFilters.map((d) => (
              <div key={d} className="chat__filter-chip">
                <span className="chat__filter-chip__label">@{d}</span>
                <button
                  className="chat__filter-chip__remove"
                  onClick={() => onClearFilter?.(d)}
                  aria-label={`Remove ${d} filter`}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="chat__input-row">
          <textarea
            ref={textareaRef}
            className="chat__input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={deviceFilters.length > 0 ? `Ask about ${deviceFilters.join(', ')}...` : 'Ask about gear, MIDI routing, signal flow...'}
            rows={1}
          />
          <button
            className="chat__send"
            onClick={() => void submit()}
            disabled={!input.trim() || loading}
            aria-label="Send"
          >
            ↑
          </button>
        </div>
      </div>
    </div>
  )
}
