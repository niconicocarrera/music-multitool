import { useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { DiagramRenderer } from '../DiagramRenderer/DiagramRenderer'
import { ConfidenceMeter } from '../ConfidenceMeter/ConfidenceMeter'
import type { Message } from '../../types'
import './AnswerRenderer.css'

interface Segment {
  type: 'text' | 'mermaid' | 'code'
  content: string
  lang?: string
}

function parseSegments(raw: string): Segment[] {
  const segments: Segment[] = []
  const fenceRe = /```(\w*)\n([\s\S]*?)```/g
  let last = 0
  let match: RegExpExecArray | null

  while ((match = fenceRe.exec(raw)) !== null) {
    if (match.index > last) {
      segments.push({ type: 'text', content: raw.slice(last, match.index) })
    }
    const lang = match[1].trim().toLowerCase()
    const content = match[2].trim()
    segments.push(lang === 'mermaid' ? { type: 'mermaid', content } : { type: 'code', content, lang })
    last = match.index + match[0].length
  }

  if (last < raw.length) {
    segments.push({ type: 'text', content: raw.slice(last) })
  }

  return segments
}

function splitSummaryDetail(text: string): { summary: string; detail: string | null } {
  const lines = text.split('\n')
  const breakIdx = lines.findIndex((l, i) => i > 0 && (l.startsWith('##') || l.startsWith('**') || l === ''))
  if (breakIdx < 1 || breakIdx > 4) return { summary: text, detail: null }
  return {
    summary: lines.slice(0, breakIdx).join('\n').trim(),
    detail: lines.slice(breakIdx).join('\n').trim() || null,
  }
}

function MDBlock({ content }: { content: string }) {
  return (
    <div className="answer-md">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
    </div>
  )
}

interface Props {
  message: Message
}

export function AnswerRenderer({ message }: Props) {
  const [expanded, setExpanded] = useState(false)

  if (message.role === 'user') {
    return <div className="answer-user">{message.content}</div>
  }

  const segments = parseSegments(message.content)
  const firstText = segments.find((s) => s.type === 'text')
  const { summary, detail } = firstText
    ? splitSummaryDetail(firstText.content)
    : { summary: '', detail: null }

  const hasDetail = detail || segments.length > 1
  // A refusal or an error used no sources, so there is nothing to rate.
  const hasSources = !!message.source_ids?.length

  return (
    <div className="answer-assistant">
      {message.low_confidence && hasSources && (
        <div className="answer-warning">
          Unverified sources. Treat as a starting point and verify independently.
        </div>
      )}

      <MDBlock content={summary} />

      {hasDetail && (
        <>
          {expanded && (
            <div className="answer-detail">
              {detail && <MDBlock content={detail} />}
              {segments.slice(1).map((seg, i) => {
                if (seg.type === 'mermaid') return <DiagramRenderer key={i} chart={seg.content} />
                if (seg.type === 'code') return (
                  <pre key={i} className="answer-code-block">
                    <code>{seg.content}</code>
                  </pre>
                )
                return <MDBlock key={i} content={seg.content} />
              })}
            </div>
          )}
          <button
            className="answer-expand"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? 'Show less' : 'Show more'}
          </button>
        </>
      )}

      {segments.length === 1 && segments[0].type === 'mermaid' && (
        <DiagramRenderer chart={segments[0].content} />
      )}

      {message.confidence_score !== undefined && hasSources && (
        <div className="answer-footer">
          <ConfidenceMeter
            score={message.confidence_score}
            sourceCount={message.source_ids?.length}
            fromCache={message.from_cache}
          />
        </div>
      )}
    </div>
  )
}
