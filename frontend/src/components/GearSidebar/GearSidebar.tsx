import { useEffect, useState } from 'react'
import { listSources, adminDeleteSource } from '../../lib/api'
import type { Source } from '../../types'
import './GearSidebar.css'

interface DeviceGroup {
  device: string
  tags: string[]
  sources: Source[]
}

const STRIP_SUFFIXES = /\b(manual|forum|thread|guide|reference|documentation|doc|docs|sheet|spec|specs|pdf)\b/gi

function extractDeviceName(title: string): string {
  return title.replace(STRIP_SUFFIXES, '').replace(/\s+/g, ' ').trim()
}

function filterDisplayTags(tags: string[], device: string): string[] {
  const normalized = device.toLowerCase().replace(/[-\s]/g, '')
  return tags.filter((t) => !normalized.includes(t.toLowerCase().replace(/[-\s]/g, '')))
}

function groupByDevice(sources: Source[]): DeviceGroup[] {
  const map = new Map<string, DeviceGroup>()

  for (const source of sources) {
    const device = extractDeviceName(source.title)
    const key = device.toLowerCase()

    if (!map.has(key)) {
      map.set(key, { device, tags: [], sources: [] })
    }
    const group = map.get(key)!

    const allTags = [...new Set([...group.tags, ...source.gear_tags])]
    group.tags = filterDisplayTags(allTags, device)

    const alreadyHasTitle = group.sources.some((s) => s.title === source.title)
    if (!alreadyHasTitle) group.sources.push(source)
  }

  return Array.from(map.values()).sort((a, b) => a.device.localeCompare(b.device))
}

function confidenceColor(score: number) {
  if (score >= 75) return 'var(--confidence-high)'
  if (score >= 55) return 'var(--confidence-mid)'
  return 'var(--confidence-low)'
}

interface Props {
  onSelectDevice: (device: string, multi: boolean) => void
  selectedDevices: string[]
}

export function GearSidebar({ onSelectDevice, selectedDevices }: Props) {
  const [groups, setGroups] = useState<DeviceGroup[]>([])
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    listSources()
      .then((sources) => {
        const grouped = groupByDevice(sources)
        setGroups(grouped)
        if (grouped.length > 0) {
          setExpanded(new Set([grouped[0].device]))
        }
      })
      .finally(() => setLoading(false))
  }, [])

  function toggle(device: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      next.has(device) ? next.delete(device) : next.add(device)
      return next
    })
  }

  function handleSelect(device: string, e: React.MouseEvent) {
    onSelectDevice(device, e.metaKey || e.ctrlKey)
  }

  async function handleDelete(sourceId: string, deviceKey: string) {
    await adminDeleteSource(sourceId)
    setGroups((prev) =>
      prev
        .map((g) => {
          if (g.device.toLowerCase() !== deviceKey) return g
          const remaining = g.sources.filter((s) => s.id !== sourceId)
          return { ...g, sources: remaining }
        })
        .filter((g) => g.sources.length > 0)
    )
  }

  if (loading) {
    return (
      <div className="gear-sidebar">
        <div className="gear-sidebar__header">Library</div>
        <div className="gear-sidebar__empty">Loading...</div>
      </div>
    )
  }

  if (groups.length === 0) {
    return (
      <div className="gear-sidebar">
        <div className="gear-sidebar__header">Library</div>
        <div className="gear-sidebar__empty">
          No sources yet. Upload a manual to get started.
        </div>
      </div>
    )
  }

  return (
    <div className="gear-sidebar">
      <div className="gear-sidebar__header">Library</div>
      <div className="gear-sidebar__tree">
        {groups.map((group) => {
          const isExpanded = expanded.has(group.device)
          const isSelected = selectedDevices.includes(group.device)

          return (
            <div key={group.device} className="gear-device">
              <div
                className={`gear-device__row ${isSelected ? 'gear-device__row--selected' : ''}`}
                onClick={() => toggle(group.device)}
              >
                <span className={`gear-device__arrow ${isExpanded ? 'gear-device__arrow--open' : ''}`}>
                  ›
                </span>
                <span className="gear-device__name">{group.device}</span>
                {group.tags.length > 0 && (
                  <div className="gear-device__tags" onClick={(e) => e.stopPropagation()}>
                    {group.tags.map((t) => (
                      <span key={t} className="gear-device__tag-chip">{t}</span>
                    ))}
                  </div>
                )}
              </div>

              {isExpanded && (
                <div className="gear-device__sources">
                  {group.sources.map((src) => (
                    <div
                      key={src.id}
                      className="gear-source"
                      onClick={(e) => handleSelect(group.device, e)}
                      title={`Click to filter · Cmd+click to add`}
                    >
                      <button
                        className="gear-source__delete"
                        onClick={(e) => {
                          e.stopPropagation()
                          void handleDelete(src.id, group.device.toLowerCase())
                        }}
                        aria-label="Delete source"
                      >
                        ✕
                      </button>
                      <div className="gear-source__icon">
                        {src.source_type === 'pdf' ? '📄' : '🔗'}
                      </div>
                      <div className="gear-source__meta">
                        <span className="gear-source__title">{src.title}</span>
                        <div className="gear-source__score-row">
                          <div
                            className="gear-source__score-bar"
                            style={{
                              width: `${src.confidence_score}%`,
                              background: confidenceColor(src.confidence_score),
                            }}
                          />
                          <span
                            className="gear-source__score-label"
                            style={{ color: confidenceColor(src.confidence_score) }}
                          >
                            {src.confidence_score}%
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
