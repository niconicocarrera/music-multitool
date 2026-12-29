import { lazy, Suspense } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { linkPages, type Page } from './ask'

const Diagram = lazy(() => import('../components/DiagramRenderer/DiagramRenderer').then((m) => ({ default: m.DiagramRenderer })))

type Props = { text: string; pages: Page[]; cited: Page; onCite: (page: Page) => void }

/** An answer a model wrote. Its page numbers become buttons, when it was given that page. */
export default function Written({ text, pages, cited, onCite }: Props) {
  // Odd parts are fenced blocks, which are left as they are.
  return text.split(/(```[\s\S]*?(?:```|$))/).map((part, i) => {
    if (i % 2) {
      const [, lang, code] = part.match(/^```(\w*)\n?([\s\S]*?)(?:```)?$/)!
      if (lang === 'mermaid') return <Suspense key={i} fallback={null}><Diagram chart={code.trim()} /></Suspense>
      return <pre key={i} tabIndex={0}>{code}</pre>
    }
    const linked: Page[] = []
    const source = linkPages(part, pages)
      .map((p) => (typeof p === 'string' ? p : p.page ? `[${p.text}](#page-${linked.push(p.page) - 1})` : p.text))
      .join('')
    return (
      <div className="written" key={i}>
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          // A model could be talked into naming an image address, which the browser would then load.
          disallowedElements={['img']}
          components={{
            a({ href, children }) {
              const page = linked[Number(href?.match(/^#page-(\d+)$/)?.[1])]
              if (!page) return <>{children}</>
              const current = page.id === cited.id && page.mark === cited.mark
              return <button type="button" className="ref" aria-current={current || undefined} onClick={() => onCite(page)}>{children}</button>
            },
          }}
        >
          {source}
        </ReactMarkdown>
      </div>
    )
  })
}
