import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Catch } from './Catch'
import { Door } from './Door'

const broken = (
  <main className="broken" role="alert">
    <p>Something broke on this page.</p>
    <button type="button" className="btn" onClick={() => location.reload()}>Reload</button>
  </main>
)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Catch fallback={broken}><Door /></Catch>
  </StrictMode>
)
