import './ConfidenceMeter.css'

interface Props {
  score: number
  sourceCount?: number
  fromCache?: boolean
}

function getLabel(score: number): string {
  if (score >= 75) return 'High confidence'
  if (score >= 55) return 'Medium confidence'
  return 'Low confidence'
}

function getColor(score: number): string {
  if (score >= 75) return 'var(--confidence-high)'
  if (score >= 55) return 'var(--confidence-mid)'
  return 'var(--confidence-low)'
}

export function ConfidenceMeter({ score, sourceCount, fromCache }: Props) {
  const color = getColor(score)
  const label = getLabel(score)

  return (
    <div className="confidence-meter">
      <div className="confidence-meter__bar-wrap">
        <div
          className="confidence-meter__bar"
          style={{ width: `${score}%`, background: color }}
          role="progressbar"
          aria-valuenow={score}
          aria-valuemin={0}
          aria-valuemax={100}
        />
      </div>
      <div className="confidence-meter__meta">
        <span className="confidence-meter__label" style={{ color }}>
          {label}, {score}%
        </span>
        {sourceCount !== undefined && (
          <span className="confidence-meter__sources">
            {sourceCount} source{sourceCount !== 1 ? 's' : ''}
          </span>
        )}
        {fromCache && <span className="confidence-meter__cache">cached</span>}
      </div>
    </div>
  )
}
