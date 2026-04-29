import { useState, useRef, useCallback } from 'react'
import { ingestPdf, ingestUrl } from '../../lib/api'
import './SourceUpload.css'

function parseFilename(filename: string): { title: string; tags: string } {
  const base = filename.replace(/\.pdf$/i, '')
  const parts = base.split('_').filter(Boolean)
  if (parts.length < 2) return { title: base, tags: '' }
  const brand = parts[0]
  const model = parts[1]
  const type = parts[2] ?? 'manual'
  const title = `${capitalize(brand)} ${model.toUpperCase()} ${capitalize(type)}`
  const tags = [brand, type].join(', ')
  return { title, tags }
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

interface Props {
  onSuccess?: (sourceId: string, chunkCount: number) => void
}

type Tab = 'pdf' | 'url'
type Status = 'idle' | 'uploading' | 'success' | 'error'

export function SourceUpload({ onSuccess }: Props) {
  const [tab, setTab] = useState<Tab>('pdf')
  const [dragging, setDragging] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [tags, setTags] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [message, setMessage] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const applyFile = useCallback((f: File) => {
    setFile(f)
    const parsed = parseFilename(f.name)
    if (!title) setTitle(parsed.title)
    if (!tags) setTags(parsed.tags)
  }, [title, tags])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const dropped = e.dataTransfer.files[0]
    if (dropped?.type === 'application/pdf') {
      applyFile(dropped)
    } else {
      setMessage('Only PDF files are supported via drag-and-drop.')
      setStatus('error')
    }
  }, [applyFile])

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0]
    if (selected) applyFile(selected)
  }

  const submit = async () => {
    if (!title.trim()) { setMessage('Title is required.'); setStatus('error'); return }

    setStatus('uploading')
    setMessage('')
    try {
      let result: { source_id: string; chunk_count: number }
      if (tab === 'pdf') {
        if (!file) { setMessage('Select a PDF first.'); setStatus('error'); return }
        result = await ingestPdf(file, title, tags)
      } else {
        if (!url.trim()) { setMessage('Enter a URL.'); setStatus('error'); return }
        result = await ingestUrl(url, title, tags)
      }
      setStatus('success')
      setMessage(`Uploaded. ${result.chunk_count} chunks indexed. Pending admin review.`)
      setFile(null); setUrl(''); setTitle(''); setTags('')
      onSuccess?.(result.source_id, result.chunk_count)
    } catch (e) {
      setStatus('error')
      setMessage(e instanceof Error ? e.message : 'Upload failed.')
    }
  }

  return (
    <div className="source-upload">
      <h2 className="source-upload__heading">Add a Source</h2>
      <p className="source-upload__sub">
        Your source will be available immediately in your personal library. It joins the high-level database after admin review.
      </p>

      <div className="source-upload__tabs">
        <button
          className={`source-upload__tab ${tab === 'pdf' ? 'source-upload__tab--active' : ''}`}
          onClick={() => setTab('pdf')}
        >
          PDF Manual
        </button>
        <button
          className={`source-upload__tab ${tab === 'url' ? 'source-upload__tab--active' : ''}`}
          onClick={() => setTab('url')}
        >
          URL / Forum
        </button>
      </div>

      {tab === 'pdf' && (
        <div
          className={`source-upload__dropzone ${dragging ? 'source-upload__dropzone--active' : ''} ${file ? 'source-upload__dropzone--filled' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,application/pdf"
            className="source-upload__file-input"
            onChange={handleFileChange}
          />
          {file ? (
            <div className="source-upload__file-name">
              <span className="source-upload__file-icon">📄</span>
              {file.name}
              <button
                className="source-upload__file-remove"
                onClick={(e) => { e.stopPropagation(); setFile(null) }}
              >
                ✕
              </button>
            </div>
          ) : (
            <>
              <div className="source-upload__drop-icon">↓</div>
              <p className="source-upload__drop-text">Drop a PDF here or click to browse</p>
            </>
          )}
        </div>
      )}

      {tab === 'url' && (
        <input
          className="source-upload__text-input"
          type="url"
          placeholder="https://forum.korg.com/..."
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
      )}

      <input
        className="source-upload__text-input"
        type="text"
        placeholder="Title (e.g. SP-404 SX Manual)"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />

      <input
        className="source-upload__text-input"
        type="text"
        placeholder="Gear tags, comma-separated (e.g. sp404, roland, sampling)"
        value={tags}
        onChange={(e) => setTags(e.target.value)}
      />

      {message && (
        <p className={`source-upload__message source-upload__message--${status}`}>
          {message}
        </p>
      )}

      <button
        className="source-upload__submit"
        onClick={() => void submit()}
        disabled={status === 'uploading'}
      >
        {status === 'uploading' ? 'Uploading...' : 'Upload Source'}
      </button>
    </div>
  )
}
