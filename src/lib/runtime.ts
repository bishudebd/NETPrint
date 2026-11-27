/**
 * NEPrint Runtime Bridge — Safe separation between NEPrint Desktop (Tauri 2)
 * and NEPrint Web (Standard Browser / Vercel deployment).
 *
 * All Tauri APIs are loaded dynamically ONLY when running inside the Tauri
 * desktop shell so standard browsers never crash from missing IPC internals.
 */

export class DesktopRequiredError extends Error {
  constructor(feature = 'This feature') {
    super(`${feature} requires NEPrint Desktop installed on your shop PC.`)
    this.name = 'DesktopRequiredError'
  }
}

/**
 * Safely detects whether the application is currently executing inside
 * the NEPrint Desktop (Tauri 2) runtime vs. a standard web browser.
 */
export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false
  const win = window as unknown as {
    __TAURI_INTERNALS__?: unknown
    __TAURI__?: unknown
  }
  return Boolean(win.__TAURI_INTERNALS__ || win.__TAURI__)
}

/**
 * Invokes a Tauri Rust command only in NEPrint Desktop.
 * In web browsers, throws a typed DesktopRequiredError instead of crashing.
 */
export async function safeInvoke<T>(
  command: string,
  args?: Record<string, unknown>,
  featureLabel?: string
): Promise<T> {
  if (!isTauriRuntime()) {
    throw new DesktopRequiredError(featureLabel || command)
  }
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(command, args)
}

/**
 * Subscribes to a Tauri desktop event only in NEPrint Desktop.
 * In web browsers, safely resolves to a no-op unlisten function.
 */
export async function safeListen<T>(
  event: string,
  handler: (payload: T) => void
): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {}
  }
  const { listen } = await import('@tauri-apps/api/event')
  return listen<T>(event, e => handler(e.payload))
}

/**
 * Opens a local file path via Tauri Opener plugin only in NEPrint Desktop.
 */
export async function safeOpenPath(filePath: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new DesktopRequiredError('Opening local printer spool files')
  }
  const { openPath } = await import('@tauri-apps/plugin-opener')
  await openPath(filePath)
}

/**
 * Client-side SPA navigation helper compatible with Vercel rewrites and
 * standard browser History API (back/forward + direct URL refresh).
 */
export function navigateTo(path: string): void {
  if (typeof window === 'undefined') return
  const normalized = path.startsWith('/') ? path : `/${path}`
  if (window.location.pathname + window.location.search === normalized) return
  window.history.pushState({}, '', normalized)
  window.dispatchEvent(new PopStateEvent('popstate'))
}
