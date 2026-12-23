import './ConfidenceMeter.css'

interface Props {
  /** How trusted the sources are. It does not rate the answer. */
  score: number
  sourceCount?: number
  fromCache?: boolean
}

function getColor(score: number): string {
  if (score >= 75) return 'var(--confidence-high)'
  if (score >= 55) return 'var(--confidence-mid)'
  return 'var(--confidence-low)'
}

export function ConfidenceMeter({ score, sourceCount, fromCache }: Props) {
  const color = getColor(score)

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
          Source trust, {score}%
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
