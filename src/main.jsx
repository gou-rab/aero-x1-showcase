import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'

// StrictMode is intentionally omitted: its double-mounted effects make drei's <Html>
// portals race in development, and the WebGL scene manages its own resource lifecycle.
createRoot(document.getElementById('root')).render(<App />)
