import { useEffect, useState } from 'react'
import { adminListSources, adminPromoteSource, adminFlagSource, adminDeleteSource, adminUpdateScore } from '../../lib/api'
import { ConfidenceMeter } from '../ConfidenceMeter/ConfidenceMeter'
import type { Source } from '../../types'
import './AdminPanel.css'

export function AdminPanel() {
  const [sources, setSources] = useState<Source[]>([])
  const [loading, setLoading] = useState(true)
  const [editingScore, setEditingScore] = useState<{ id: string; value: number } | null>(null)

  const load = async () => {
    setLoading(true)
    const data = await adminListSources()
    setSources(data)
    setLoading(false)
  }

  useEffect(() => { void load() }, [])

  const promote = async (id: string) => {
    await adminPromoteSource(id, 85)
    await load()
  }

  const flag = async (id: string) => {
    await adminFlagSource(id, 20)
    await load()
  }

  const remove = async (id: string) => {
    if (!confirm('Delete this source and all its chunks?')) return
    await adminDeleteSource(id)
    await load()
  }

  const saveScore = async () => {
    if (!editingScore) return
    await adminUpdateScore(editingScore.id, editingScore.value)
    setEditingScore(null)
    await load()
  }

  if (loading) return <div className="admin-panel__loading">Loading sources...</div>

  const pending = sources.filter((s) => s.tier === 'user' && !s.flagged)
  const approved = sources.filter((s) => s.tier === 'high')
  const flagged = sources.filter((s) => s.flagged)

  return (
    <div className="admin-panel">
      <h2 className="admin-panel__heading">Source Management</h2>

      <Section title={`Pending Review (${pending.length})`} sources={pending}
        onPromote={promote} onFlag={flag} onDelete={remove}
        editingScore={editingScore} onEditScore={setEditingScore} onSaveScore={saveScore}
      />
      <Section title={`Approved (${approved.length})`} sources={approved}
        onFlag={flag} onDelete={remove}
        editingScore={editingScore} onEditScore={setEditingScore} onSaveScore={saveScore}
      />
      <Section title={`Flagged (${flagged.length})`} sources={flagged}
        onPromote={promote} onDelete={remove}
        editingScore={editingScore} onEditScore={setEditingScore} onSaveScore={saveScore}
      />
    </div>
  )
}

interface SectionProps {
  title: string
  sources: Source[]
  onPromote?: (id: string) => void
  onFlag?: (id: string) => void
  onDelete: (id: string) => void
  editingScore: { id: string; value: number } | null
  onEditScore: (s: { id: string; value: number } | null) => void
  onSaveScore: () => void
}

function Section({ title, sources, onPromote, onFlag, onDelete, editingScore, onEditScore, onSaveScore }: SectionProps) {
  if (sources.length === 0) return null
  return (
    <div className="admin-section">
      <h3 className="admin-section__title">{title}</h3>
      <div className="admin-section__list">
        {sources.map((s) => (
          <div key={s.id} className="admin-card">
            <div className="admin-card__header">
              <div>
                <p className="admin-card__title">{s.title}</p>
                <p className="admin-card__meta">
                  {s.source_type.toUpperCase()}
                  {s.gear_tags.length > 0 && ` · ${s.gear_tags.join(', ')}`}
                  {' · '}{new Date(s.created_at).toLocaleDateString()}
                </p>
              </div>
              <div className="admin-card__tier">{s.tier}</div>
            </div>

            {editingScore?.id === s.id ? (
              <div className="admin-card__score-edit">
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={editingScore.value}
                  onChange={(e) => onEditScore({ id: s.id, value: Number(e.target.value) })}
                />
                <span>{editingScore.value}%</span>
                <button className="admin-btn admin-btn--save" onClick={onSaveScore}>Save</button>
                <button className="admin-btn" onClick={() => onEditScore(null)}>Cancel</button>
              </div>
            ) : (
              <div
                className="admin-card__meter"
                onClick={() => onEditScore({ id: s.id, value: s.confidence_score })}
                title="Click to adjust score"
              >
                <ConfidenceMeter score={s.confidence_score} />
              </div>
            )}

            <div className="admin-card__actions">
              {onPromote && (
                <button className="admin-btn admin-btn--promote" onClick={() => onPromote(s.id)}>
                  Promote
                </button>
              )}
              {onFlag && (
                <button className="admin-btn admin-btn--flag" onClick={() => onFlag(s.id)}>
                  Flag
                </button>
              )}
              <button className="admin-btn admin-btn--delete" onClick={() => onDelete(s.id)}>
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
