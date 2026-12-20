import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, HashRouter } from 'react-router-dom'
import App from './App'
import './index.css'

// Log uncaught errors so the Android WebView console can show them in logcat and never fail silently.
window.addEventListener('error', (e) => {
  console.error('PLAYORA runtime error:', e.message, e.filename, e.lineno)
})
window.addEventListener('unhandledrejection', (e) => {
  console.error('PLAYORA unhandled rejection:', (e as any)?.reason)
})

// Use a hash router when loaded from a file:// URL (Android WebView), so routes
// work without a server. Keep BrowserRouter on the web.
const Router = window.location.protocol === 'file:' ? HashRouter : BrowserRouter

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Router>
      <App />
    </Router>
  </React.StrictMode>,
)
