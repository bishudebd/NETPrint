/**
 * NEPrint Security & Validation Utilities
 * Enforces URL validation, upload MIME/extension/size checks, filename sanitization,
 * and safe external navigation.
 */

export const MAX_DOC_SIZE_BYTES = 25 * 1024 * 1024 // 25 MB
export const MAX_CARD_IMAGE_SIZE_BYTES = 15 * 1024 * 1024 // 15 MB

const ALLOWED_DOC_MIME = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
])

const ALLOWED_IMAGE_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
])

const ALLOWED_DOC_EXT = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp'])
const ALLOWED_IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp'])

export type FileValidationResult =
  | { valid: true }
  | { valid: false; error: string }

function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.')
  if (idx === -1) return ''
  return filename.slice(idx).toLowerCase()
}

/**
 * Validates customer document or ID card image uploads before reading or uploading.
 */
export function validateUploadFile(
  file: File,
  kind: 'document' | 'card'
): FileValidationResult {
  if (!file || file.size <= 0) {
    return { valid: false, error: 'Selected file is empty or unreadable.' }
  }

  const maxBytes = kind === 'card' ? MAX_CARD_IMAGE_SIZE_BYTES : MAX_DOC_SIZE_BYTES
  const maxMb = Math.round(maxBytes / (1024 * 1024))
  if (file.size > maxBytes) {
    return {
      valid: false,
      error: `File size exceeds the ${maxMb} MB limit (${(file.size / (1024 * 1024)).toFixed(1)} MB selected).`,
    }
  }

  const ext = getExtension(file.name)
  const mime = (file.type || '').toLowerCase()

  if (kind === 'card') {
    const extOk = ALLOWED_IMAGE_EXT.has(ext)
    const mimeOk = mime ? ALLOWED_IMAGE_MIME.has(mime) : extOk
    if (!extOk && !mimeOk) {
      return {
        valid: false,
        error: 'Only JPG, PNG, or WEBP images are supported for ID cards.',
      }
    }
    return { valid: true }
  }

  const extOk = ALLOWED_DOC_EXT.has(ext)
  const mimeOk = mime ? ALLOWED_DOC_MIME.has(mime) : extOk
  if (!extOk || !mimeOk) {
    return {
      valid: false,
      error: 'Unsupported file type. Please upload a PDF, JPG, PNG, or WEBP file.',
    }
  }

  return { valid: true }
}

/**
 * Sanitizes a filename for Supabase Storage keys, preventing path traversal or control chars.
 */
export function sanitizeFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() || 'document.pdf'
  const cleaned = base
    .replace(/\.\.+/g, '.')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^_+/, '')
    .slice(0, 120)
  return cleaned || 'document.pdf'
}

/**
 * Sanitizes a permanent Shop Unique ID to strict lowercase alphanumeric + underscore.
 */
export function sanitizeShopId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 48)
}

/**
 * Validates that a URL uses strictly http: or https: (blocking javascript:, data:, vbscript:, etc.).
 */
export function isSafeHttpUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false
  try {
    const parsed = new URL(rawUrl.trim())
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

/**
 * Verifies a cloud print document URL belongs to the configured Supabase Storage host
 * before downloading or opening.
 */
export function isTrustedStorageUrl(
  rawUrl: string | null | undefined,
  supabaseUrl: string
): boolean {
  if (!rawUrl || !isSafeHttpUrl(rawUrl)) return false
  try {
    const target = new URL(rawUrl)
    const expected = new URL(supabaseUrl)
    return (
      target.protocol === 'https:' &&
      target.hostname === expected.hostname &&
      target.pathname.includes('/storage/v1/object/')
    )
  } catch {
    return false
  }
}

/**
 * Computes a clean, safe public deployment base URL for customer QR links.
 */
export function sanitizePublicAppUrl(url: string | null | undefined): string {
  const envDefault =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_PUBLIC_APP_URL
      ? String(import.meta.env.VITE_PUBLIC_APP_URL).trim()
      : ''

  const browserOrigin =
    typeof window !== 'undefined' &&
    window.location.origin &&
    !window.location.hostname.includes('127.0.0.1') &&
    !window.location.hostname.includes('localhost')
      ? window.location.origin
      : ''

  const fallback =
    (envDefault && isSafeHttpUrl(envDefault) ? envDefault : '') ||
    (browserOrigin && isSafeHttpUrl(browserOrigin) ? browserOrigin : '') ||
    'https://nearbyprint-web.vercel.app'

  if (!url) return fallback.replace(/\/$/, '')
  const trimmed = url.trim()
  if (
    !trimmed ||
    !isSafeHttpUrl(trimmed) ||
    trimmed.includes('127.0.0.1') ||
    trimmed.includes('localhost') ||
    trimmed.includes(':1420')
  ) {
    return fallback.replace(/\/$/, '')
  }
  return trimmed.replace(/\/$/, '')
}

/**
 * Safely opens a validated http/https URL in a new tab using noopener,noreferrer
 * (avoids raw window.open and reverse tabnabbing).
 */
export function openSafeExternalUrl(url: string | null | undefined): boolean {
  if (!isSafeHttpUrl(url)) return false
  const anchor = document.createElement('a')
  anchor.href = url!.trim()
  anchor.target = '_blank'
  anchor.rel = 'noopener noreferrer'
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  return true
}

/**
 * Exports a rendered QRCodeSVG element to a crisp, high-resolution PNG file download
 * with NEPrint branding header and shop label.
 */
export function downloadQrSvgAsPng(
  svgElementId: string,
  filename: string,
  shopTitle: string,
  subtitle: string
): boolean {
  const svgEl = document.getElementById(svgElementId)
  if (!svgEl) return false

  const serializer = new XMLSerializer()
  const svgStr = serializer.serializeToString(svgEl)
  const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(svgBlob)

  const img = new Image()
  img.onload = () => {
    const canvas = document.createElement('canvas')
    const width = 720
    const height = 900
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      URL.revokeObjectURL(url)
      return
    }

    // Crisp white card background with deep navy border
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)

    ctx.fillStyle = '#0b1220'
    ctx.fillRect(0, 0, width, 150)

    // NEPrint header
    ctx.fillStyle = '#ffffff'
    ctx.font = '800 42px "Plus Jakarta Sans", system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('NEPrint', width / 2, 74)

    ctx.fillStyle = '#93c5fd'
    ctx.font = '700 15px "Plus Jakarta Sans", system-ui, sans-serif'
    ctx.fillText('PRINT SMART. PRINT ANYWHERE.', width / 2, 112)

    // Shop name
    ctx.fillStyle = '#0f172a'
    ctx.font = '700 28px "Plus Jakarta Sans", system-ui, sans-serif'
    ctx.fillText(shopTitle || 'NEPrint Counter', width / 2, 212)

    // QR frame
    const qrSize = 440
    const qrX = (width - qrSize) / 2
    const qrY = 250
    ctx.strokeStyle = '#e2e8f0'
    ctx.lineWidth = 4
    ctx.strokeRect(qrX - 18, qrY - 18, qrSize + 36, qrSize + 36)
    ctx.drawImage(img, qrX, qrY, qrSize, qrSize)

    // Footer text
    ctx.fillStyle = '#1e3a8a'
    ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif'
    ctx.fillText('Scan with phone camera to upload & print', width / 2, 765)

    ctx.fillStyle = '#64748b'
    ctx.font = '500 16px "JetBrains Mono", monospace'
    ctx.fillText(subtitle.slice(0, 58), width / 2, 812)

    ctx.fillStyle = '#94a3b8'
    ctx.font = '500 14px "Plus Jakarta Sans", system-ui, sans-serif'
    ctx.fillText('Files are automatically deleted after printing.', width / 2, 858)

    const pngUrl = canvas.toDataURL('image/png')
    const link = document.createElement('a')
    link.href = pngUrl
    link.download = sanitizeFileName(filename.endsWith('.png') ? filename : `${filename}.png`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }
  img.onerror = () => URL.revokeObjectURL(url)
  img.src = url
  return true
}
