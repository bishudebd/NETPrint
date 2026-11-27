import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import CustomerUploadPortal from './CustomerUploadPortal'
import AdminPanel from './AdminPanel'
import { isTauriRuntime } from './lib/runtime'
import './index.css'

function RootRouter() {
  const [currentPath, setCurrentPath] = React.useState(() => {
    return window.location.pathname + window.location.search + window.location.hash
  })

  React.useEffect(() => {
    const handleLocationChange = () => {
      setCurrentPath(window.location.pathname + window.location.search + window.location.hash)
    }
    window.addEventListener('popstate', handleLocationChange)
    window.addEventListener('hashchange', handleLocationChange)
    return () => {
      window.removeEventListener('popstate', handleLocationChange)
      window.removeEventListener('hashchange', handleLocationChange)
    }
  }, [])

  const lower = currentPath.toLowerCase()
  const isTauri = isTauriRuntime()

  // Update document title dynamically based on active NEPrint product route
  React.useEffect(() => {
    if (lower.startsWith('/admin') || lower.includes('#/admin') || lower.startsWith('/control')) {
      document.title = 'NEPrint Control — Super Admin Console'
    } else if (
      lower.startsWith('/shop-panel') ||
      lower.startsWith('/dashboard') ||
      lower.includes('#dashboard') ||
      lower.includes('mode=dashboard') ||
      (isTauri &&
        !lower.includes('/portal') &&
        !lower.includes('/upload') &&
        !lower.includes('/shop') &&
        !lower.includes('shop='))
    ) {
      document.title = isTauri
        ? 'NEPrint Desktop — Print Smart. Print Anywhere.'
        : 'NEPrint Web — Shop Counter Dashboard'
    } else {
      document.title = 'NEPrint Upload — Print Smart. Print Anywhere.'
    }
  }, [lower, isTauri])

  // NEPrint Control (Super Admin): /admin, /control, #/admin
  if (lower.startsWith('/admin') || lower.startsWith('/control') || lower.includes('#/admin')) {
    return <AdminPanel />
  }

  // NEPrint Web / Desktop Shop Owner Dashboard: /shop-panel, /dashboard, #dashboard, ?mode=dashboard
  if (
    lower.startsWith('/shop-panel') ||
    lower.startsWith('/dashboard') ||
    lower.includes('#dashboard') ||
    lower.includes('mode=dashboard')
  ) {
    return <App />
  }

  // Preview portal from NEPrint Desktop
  if (lower.includes('preview-portal') || lower.includes('preview-upload') || lower.includes('#portal')) {
    return <CustomerUploadPortal />
  }

  // Customer Upload Portal routes: /portal, /upload, /shop/:id, ?shop=
  const isCustomerRoute =
    lower.includes('/portal') ||
    lower.includes('/upload') ||
    lower.includes('/shop') ||
    lower.includes('shop=')

  // In Web Browser (Vercel / Mobile), default to NEPrint Upload portal
  if (!isTauri) {
    return <CustomerUploadPortal />
  }

  // In NEPrint Desktop with explicit customer preview route
  if (isCustomerRoute) {
    return <CustomerUploadPortal />
  }

  // Default inside NEPrint Desktop is the Shop Counter Dashboard
  return <App />
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <RootRouter />
  </React.StrictMode>
)
