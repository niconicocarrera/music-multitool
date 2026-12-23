import { useState, useEffect } from 'react'
import type { User } from '@supabase/supabase-js'
import { ChatInterface } from './components/ChatInterface/ChatInterface'
import { SourceUpload } from './components/SourceUpload/SourceUpload'
import { AdminPanel } from './components/AdminPanel/AdminPanel'
import { ModelSettings } from './components/ModelSettings/ModelSettings'
import { GearSidebar } from './components/GearSidebar/GearSidebar'
import { listSessions, deleteSession } from './lib/api'
import { supabase, signInWithGoogle, signOut } from './lib/supabase'
import { isReturningFromOpenRouter } from './lib/model'
import type { Session } from './types'
import './styles/global.css'
import './App.css'

const SESSION_KEY = 'mmt_session_id'

type View = 'chat' | 'sources' | 'model' | 'admin'

const IS_ADMIN = import.meta.env.VITE_IS_ADMIN === 'true'

export default function App() {
  const [view, setView] = useState<View>(() => isReturningFromOpenRouter() ? 'model' : 'chat')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [deviceFilters, setDeviceFilters] = useState<string[]>([])
  const [sessionId, setSessionId] = useState<string | null>(
    () => localStorage.getItem(SESSION_KEY)
  )
  const [sessions, setSessions] = useState<Session[]>([])
  const [historyOpen, setHistoryOpen] = useState(false)
  const [user, setUser] = useState<User | null>(null)

  useEffect(() => {
    // Load auth session
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null))
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null)
    })
    return () => listener.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    listSessions().then(setSessions).catch(() => setSessions([]))
  }, [])

  function handleSessionCreated(id: string, title: string) {
    setSessionId(id)
    setSessions((prev) => [{ id, title, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }, ...prev])
  }

  function startNewChat() {
    localStorage.removeItem(SESSION_KEY)
    setSessionId(null)
    setView('chat')
    setHistoryOpen(false)
  }

  function loadSession(id: string) {
    localStorage.setItem(SESSION_KEY, id)
    setSessionId(id)
    setView('chat')
    setHistoryOpen(false)
  }

  async function handleDeleteSession(id: string) {
    await deleteSession(id)
    setSessions((prev) => prev.filter((s) => s.id !== id))
    if (sessionId === id) startNewChat()
  }

  return (
    <div className="app">
      <nav className="nav">
        <div className="nav__left">
          <button
            className={`nav__sidebar-toggle ${sidebarOpen ? 'nav__sidebar-toggle--active' : ''}`}
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label="Toggle library"
            title="Toggle library"
          >
            ☰
          </button>
          <div className="nav__logo">Music Multitool</div>
        </div>
        <div className="nav__links">
          <button
            className={`nav__link ${view === 'chat' && !historyOpen ? 'nav__link--active' : ''}`}
            onClick={() => { setView('chat'); setHistoryOpen(false) }}
          >
            Ask
          </button>
          <button
            className={`nav__link ${historyOpen ? 'nav__link--active' : ''}`}
            onClick={() => setHistoryOpen((v) => !v)}
          >
            History
          </button>
          <button
            className={`nav__link ${view === 'sources' ? 'nav__link--active' : ''}`}
            onClick={() => { setView('sources'); setHistoryOpen(false) }}
          >
            Sources
          </button>
          <button
            className={`nav__link ${view === 'model' ? 'nav__link--active' : ''}`}
            onClick={() => { setView('model'); setHistoryOpen(false) }}
          >
            Model
          </button>
          {IS_ADMIN && (
            <button
              className={`nav__link ${view === 'admin' ? 'nav__link--active' : ''}`}
              onClick={() => { setView('admin'); setHistoryOpen(false) }}
            >
              Admin
            </button>
          )}
          <button className="nav__new-chat" onClick={startNewChat} title="New chat">
            + New
          </button>
          {user ? (
            <button className="nav__avatar" onClick={() => void signOut()} title={`Sign out (${user.email})`}>
              {user.user_metadata?.avatar_url
                ? <img src={user.user_metadata.avatar_url as string} alt="avatar" className="nav__avatar-img" />
                : <span>{(user.email ?? '?')[0].toUpperCase()}</span>
              }
            </button>
          ) : (
            <button className="nav__sign-in" onClick={() => void signInWithGoogle()}>
              Sign in
            </button>
          )}
        </div>
      </nav>

      <div className="app__body">
        {sidebarOpen && (
          <GearSidebar
            selectedDevices={deviceFilters}
            onSelectDevice={(device, multi) => {
              setDeviceFilters((prev) => {
                if (multi) {
                  return prev.includes(device)
                    ? prev.filter((d) => d !== device)
                    : [...prev, device]
                }
                return prev.length === 1 && prev[0] === device ? [] : [device]
              })
              setView('chat')
              setHistoryOpen(false)
            }}
          />
        )}

        <main className="app__main">
          {historyOpen ? (
            <div className="history">
              <div className="history__header">
                <span className="history__title">Conversations</span>
                <button className="history__new" onClick={startNewChat}>+ New chat</button>
              </div>
              {sessions.length === 0 ? (
                <p className="history__empty">No conversations yet.</p>
              ) : (
                <div className="history__list">
                  {sessions.map((s) => (
                    <div
                      key={s.id}
                      className={`history__item ${s.id === sessionId ? 'history__item--active' : ''}`}
                      onClick={() => loadSession(s.id)}
                    >
                      <span className="history__item-title">{s.title ?? 'Untitled'}</span>
                      <span className="history__item-date">
                        {new Date(s.updated_at).toLocaleDateString()}
                      </span>
                      <button
                        className="history__item-delete"
                        onClick={(e) => { e.stopPropagation(); void handleDeleteSession(s.id) }}
                        aria-label="Delete conversation"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              {view === 'chat' && (
                <ChatInterface
                  sessionId={sessionId}
                  onSessionCreated={handleSessionCreated}
                  deviceFilters={deviceFilters}
                  onClearFilter={(device) =>
                    setDeviceFilters((prev) =>
                      device ? prev.filter((d) => d !== device) : []
                    )
                  }
                />
              )}
              {view === 'sources' && <SourceUpload />}
              {view === 'model' && <ModelSettings />}
              {view === 'admin' && IS_ADMIN && <AdminPanel />}
            </>
          )}
        </main>
      </div>
    </div>
  )
}
