import { useEffect, useRef, useState } from 'react'
import mermaid from 'mermaid'
import './DiagramRenderer.css'

mermaid.initialize({
  startOnLoad: false,
  theme: 'dark',
  themeVariables: {
    background: '#18181c',
    primaryColor: '#7c6dfa',
    primaryTextColor: '#f0f0f4',
    primaryBorderColor: '#2e2e38',
    lineColor: '#8888aa',
    secondaryColor: '#222228',
    tertiaryColor: '#18181c',
    fontFamily: 'Inter, system-ui, sans-serif',
  },
})

interface Props {
  chart: string
}

export function DiagramRenderer({ chart }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!ref.current) return
    const id = `mermaid-${Math.random().toString(36).slice(2)}`
    mermaid
      .render(id, chart)
      .then(({ svg }) => {
        if (ref.current) ref.current.innerHTML = svg
      })
      .catch((e) => setError(String(e)))
  }, [chart])

  if (error) {
    return (
      <pre className="diagram-error">
        {chart}
      </pre>
    )
  }

  return <div className="diagram-renderer" ref={ref} />
}
