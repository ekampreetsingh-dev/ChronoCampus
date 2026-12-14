import { StrictMode } from 'react'
/* Both faces are bundled locally, so the look never depends on a network font:
   Inter carries prose and headings, JetBrains Mono carries every figure. */
import '@fontsource-variable/inter'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import '@fontsource/jetbrains-mono/700.css'
import '@fontsource/jetbrains-mono/800.css'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App'
import { AppProvider } from './context/AppContext'
import { registerServiceWorker } from './lib/pwa'

/* The worker that makes the app installable. It is registered here, once, so no
   route has to remember to ask for it. */
registerServiceWorker()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AppProvider>
        <App />
      </AppProvider>
    </BrowserRouter>
  </StrictMode>,
)
