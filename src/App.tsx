const IPP_PORT = 8631

import React, { useState, useEffect, useRef, useCallback } from 'react'
import {
  Printer, Settings, Wifi, FileText, Check, X, Moon, Sun,
  Copy, AlertTriangle, Loader2, FolderOpen, RefreshCw,
  QrCode, Globe, ShieldCheck, Network, HelpCircle, Monitor,
  Cloud, Store, ExternalLink, CheckCircle2, Download, RotateCcw,
  Lock, LogOut, Mail, Phone, MessageSquare, Laptop, ArrowRightLeft,
  Info
} from 'lucide-react'
import type { Session } from '@supabase/supabase-js'
import { QRCodeSVG } from 'qrcode.react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import { BrandMark } from './components/BrandMark'
import {
  isTauriRuntime,
  safeInvoke,
  safeListen,
  safeOpenPath,
  navigateTo,
  DesktopRequiredError,
} from './lib/runtime'
import {
  sanitizePublicAppUrl,
  sanitizeShopId,
  isTrustedStorageUrl,
  openSafeExternalUrl,
  downloadQrSvgAsPng,
} from './lib/security'
import {
  supabase,
  SUPABASE_URL,
  ShopRecord,
  CloudPrintJob,
  deleteTempDoc,
} from './supabaseClient'

type JobStatus = 'pending' | 'printing' | 'completed' | 'error' | 'canceled'

type PrintJob = {
  id: number | string
  name: string
  device: string
  user: string
  pages: number
  bytes: number
  format: string
  status: JobStatus
  message: string
  printer: string
  file_path?: string
  file_url?: string
  channel?: 'wifi' | 'web' | 'relay' | 'cloud'
  customer?: string
  color_mode?: 'bw' | 'color'
  is_card?: boolean
  cloud_job_id?: string
  created_at?: string
}

type PrinterInfo = {
  name: string
  uri: string
  isSelf: boolean
  online: boolean
}

type RelayStatus = {
  host: string
  url: string
  forwarding: boolean
  warning: string
}

type DiscoveredHost = {
  name: string
  ip: string
  port: number
  host: string
  url: string
}

const statusTone: Record<JobStatus, string> = {
  pending: 'text-amber-600 dark:text-amber-400',
  printing: 'text-blue-600 dark:text-blue-400',
  completed: 'text-emerald-600 dark:text-emerald-400',
  error: 'text-red-600 dark:text-red-400',
  canceled: 'text-muted-foreground',
}

const statusLabel: Record<JobStatus, string> = {
  pending: 'Pending',
  printing: 'Processing',
  completed: 'Printed',
  error: 'Failed',
  canceled: 'Rejected',
}

function mapCloudStatus(status: string): JobStatus {
  if (status === 'printed') return 'completed'
  if (status === 'rejected') return 'canceled'
  if (status === 'processing') return 'printing'
  if (status === 'failed') return 'error'
  return 'pending'
}

function playDoorbellChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const audioCtx = new AudioCtx()
    if (audioCtx.state === 'suspended') {
      audioCtx.resume()
    }
    const now = audioCtx.currentTime

    const osc1 = audioCtx.createOscillator()
    const gain1 = audioCtx.createGain()
    osc1.type = 'sine'
    osc1.frequency.setValueAtTime(659.25, now)
    gain1.gain.setValueAtTime(0.2, now)
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35)
    osc1.connect(gain1)
    gain1.connect(audioCtx.destination)
    osc1.start(now)
    osc1.stop(now + 0.35)

    const osc2 = audioCtx.createOscillator()
    const gain2 = audioCtx.createGain()
    osc2.type = 'sine'
    osc2.frequency.setValueAtTime(523.25, now + 0.16)
    gain2.gain.setValueAtTime(0.2, now + 0.16)
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.65)
    osc2.connect(gain2)
    gain2.connect(audioCtx.destination)
    osc2.start(now + 0.16)
    osc2.stop(now + 0.65)
  } catch {
    // Audio playback may be blocked prior to user interaction
  }
}

function HostOption({
  title,
  subtitle,
  address,
  selected,
  disabled,
  onSelect,
}: {
  title: string
  subtitle?: string
  address?: string
  selected: boolean
  disabled?: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onSelect}
      aria-pressed={selected}
      className={`w-full text-left flex items-center gap-3 p-3.5 rounded-lg border transition-colors cursor-pointer ${
        selected
          ? 'bg-blue-600/10 border-blue-500/40'
          : 'border-border hover:bg-muted/50'
      } ${disabled ? 'opacity-60 cursor-not-allowed' : ''}`}
    >
      <span
        className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
          selected ? 'border-blue-600 dark:border-blue-400' : 'border-muted-foreground/40'
        }`}
      >
        {selected && <span className="w-2 h-2 rounded-full bg-blue-600 dark:bg-blue-400" />}
      </span>
      <span className="flex flex-col gap-0.5 min-w-0 flex-1">
        <span className={`text-sm truncate ${selected ? 'font-semibold' : ''}`}>{title}</span>
        {subtitle && <span className="text-xs text-muted-foreground truncate">{subtitle}</span>}
      </span>
      {address && (
        <span className="font-mono text-xs text-muted-foreground shrink-0 select-all">{address}</span>
      )}
    </button>
  )
}

export default function App() {
  // Safe runtime detection (NEPrint Desktop Tauri 2 vs NEPrint Web Browser)
  const isTauri = isTauriRuntime()
  const activePort = isTauri
    ? IPP_PORT
    : window.location.port
      ? Number(window.location.port)
      : IPP_PORT

  // Toast / inline notification banner (replaces window.alert)
  const [notice, setNotice] = useState<{ type: 'info' | 'success' | 'error'; text: string } | null>(
    null
  )
  const showNotice = useCallback((type: 'info' | 'success' | 'error', text: string) => {
    setNotice({ type, text })
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 6000)
    return () => clearTimeout(timer)
  }, [notice])

  // Desktop broadcast & local printers
  const [isBroadcasting, setIsBroadcasting] = useState(false)
  const [broadcastError, setBroadcastError] = useState('')
  const [serverUrl, setServerUrl] = useState<string>('')
  const [localIps, setLocalIps] = useState<string[]>([])
  const [availablePrinters, setAvailablePrinters] = useState<PrinterInfo[]>([])

  const [selectedBwPrinter, setSelectedBwPrinter] = useState<string>(() => {
    return (
      localStorage.getItem('nearby_selected_bw_printer') ||
      localStorage.getItem('nearby_selected_printer') ||
      ''
    )
  })
  const [selectedColorPrinter, setSelectedColorPrinter] = useState<string>(() => {
    return localStorage.getItem('nearby_selected_color_printer') || ''
  })

  const [isFetchingPrinters, setIsFetchingPrinters] = useState<boolean>(isTauri)
  const [isRefreshing, setIsRefreshing] = useState(false)

  // Network & IP selection state (Desktop)
  const [selectedIp, setSelectedIp] = useState<string>(() => {
    return localStorage.getItem('nearby_selected_ip') || ''
  })
  const [hostnameUrl, setHostnameUrl] = useState<string>('')
  const [useHostnameQr] = useState<boolean>(() => {
    return localStorage.getItem('nearby_use_hostname_qr') === 'true'
  })
  const [firewallStatus, setFirewallStatus] = useState<string>('')
  const [isFixingFirewall, setIsFixingFirewall] = useState<boolean>(false)
  const [firewallOk, setFirewallOk] = useState<boolean>(true)

  // Auto-print controls
  const [autoPrintWifi, setAutoPrintWifi] = useState<boolean>(() => {
    return localStorage.getItem('nearby_autoprint_wifi') === 'true'
  })
  const [autoPrintWeb, setAutoPrintWeb] = useState<boolean>(() => {
    return localStorage.getItem('nearby_autoprint_web') === 'true'
  })
  const [autoPrintCloud, setAutoPrintCloud] = useState<boolean>(() => {
    return localStorage.getItem('nearby_autoprint_cloud') === 'true'
  })

  // Permanent Shop Setup
  const [shopId, setShopId] = useState<string>(() => {
    const saved = localStorage.getItem('nearby_shop_unique_id')
    if (saved === 'nootan_prints' && localStorage.getItem('nearby_shop_configured') !== 'true') {
      return ''
    }
    return saved || ''
  })
  const [shopName, setShopName] = useState<string>(() => {
    const saved = localStorage.getItem('nearby_shop_name')
    if (saved === 'Nootan Prints' && localStorage.getItem('nearby_shop_configured') !== 'true') {
      return ''
    }
    return saved || ''
  })
  const [ownerName, setOwnerName] = useState<string>(() => {
    const saved = localStorage.getItem('nearby_owner_name')
    if (saved === 'Nootan' && localStorage.getItem('nearby_shop_configured') !== 'true') {
      return ''
    }
    return saved || ''
  })
  const [publicAppUrl, setPublicAppUrl] = useState<string>(() => {
    const saved = localStorage.getItem('nearby_public_app_url')
    const sanitized = sanitizePublicAppUrl(saved)
    if (saved !== sanitized) {
      localStorage.setItem('nearby_public_app_url', sanitized)
    }
    return sanitized
  })
  const [isSavingShop, setIsSavingShop] = useState(false)
  const [showShopModal, setShowShopModal] = useState<boolean>(() => {
    const savedId = localStorage.getItem('nearby_shop_unique_id')
    const savedName = localStorage.getItem('nearby_shop_name')
    const isConfigured = localStorage.getItem('nearby_shop_configured') === 'true'
    return !savedId || !savedName || !isConfigured
  })
  const [isCloudConnected, setIsCloudConnected] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)
  const [copiedLocalLink, setCopiedLocalLink] = useState(false)
  const [copiedIpp, setCopiedIpp] = useState(false)

  // Counter view & Queue Filters
  const [counterTab, setCounterTab] = useState<'cloud' | 'wifi'>(() => {
    const saved = localStorage.getItem('nearby_counter_tab')
    return saved === 'wifi' && isTauri ? 'wifi' : 'cloud'
  })
  const [queueFilter, setQueueFilter] = useState<
    'all' | 'pending' | 'completed' | 'issues' | 'cloud' | 'wifi'
  >('all')
  const [supabaseError, setSupabaseError] = useState<string | null>(null)

  const [showQrModal, setShowQrModal] = useState(false)
  const [printStandeeType, setPrintStandeeType] = useState<'cloud' | 'wifi'>('cloud')
  const [showHelpModal, setShowHelpModal] = useState(false)
  const [isRejectingAll, setIsRejectingAll] = useState(false)

  // Shop Owner Auth & Password Recovery
  const [authLoading, setAuthLoading] = useState(true)
  const [authSession, setAuthSession] = useState<Session | null>(null)
  const [authMode, setAuthMode] = useState<'login' | 'signup' | 'reset'>('login')
  const [authEmail, setAuthEmail] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authError, setAuthError] = useState('')
  const [authMessage, setAuthMessage] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [shopLocked, setShopLocked] = useState<boolean>(() => {
    const savedId = localStorage.getItem('nearby_shop_unique_id')
    const isConfigured = localStorage.getItem('nearby_shop_configured') === 'true'
    return localStorage.getItem('nearby_shop_locked') === 'true' || Boolean(savedId && isConfigured)
  })

  // Settings Modal & Tabs
  const [showSettings, setShowSettings] = useState(false)
  const [settingsTab, setSettingsTab] = useState<'cloud' | 'network' | 'printers' | 'firewall'>(
    'cloud'
  )
  const [deviceName, setDeviceName] = useState<string>('')
  const [isSavingName, setIsSavingName] = useState(false)

  // Local LAN Relay (Desktop only)
  const [relayHost, setRelayHost] = useState('')
  const [relayStatus, setRelayStatus] = useState<RelayStatus>({
    host: '',
    url: '',
    forwarding: false,
    warning: '',
  })
  const [relayWarning, setRelayWarning] = useState('')
  const [discoveredHosts, setDiscoveredHosts] = useState<DiscoveredHost[]>([])
  const [isSavingRelay, setIsSavingRelay] = useState(false)
  const [relayBusy, setRelayBusy] = useState(false)
  const [relayResult, setRelayResult] = useState<{ ok: boolean; message: string } | null>(null)

  // Theme & Print Queue Jobs
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return (localStorage.getItem('nearby_theme') as 'light' | 'dark') || 'dark'
  })
  const [jobs, setJobs] = useState<PrintJob[]>([])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem('nearby_theme', theme)
  }, [theme])

  // Refs for auto-printing without stale closures
  const autoPrintWifiRef = useRef(autoPrintWifi)
  const autoPrintWebRef = useRef(autoPrintWeb)
  const autoPrintCloudRef = useRef(autoPrintCloud)
  const selectedBwPrinterRef = useRef(selectedBwPrinter)
  const selectedColorPrinterRef = useRef(selectedColorPrinter)
  const inFlight = useRef<Set<number | string>>(new Set())

  useEffect(() => {
    autoPrintWifiRef.current = autoPrintWifi
    localStorage.setItem('nearby_autoprint_wifi', String(autoPrintWifi))
  }, [autoPrintWifi])

  useEffect(() => {
    autoPrintWebRef.current = autoPrintWeb
    localStorage.setItem('nearby_autoprint_web', String(autoPrintWeb))
  }, [autoPrintWeb])

  useEffect(() => {
    autoPrintCloudRef.current = autoPrintCloud
    localStorage.setItem('nearby_autoprint_cloud', String(autoPrintCloud))
  }, [autoPrintCloud])

  useEffect(() => {
    selectedBwPrinterRef.current = selectedBwPrinter
    localStorage.setItem('nearby_selected_bw_printer', selectedBwPrinter)
    if (isTauri && selectedBwPrinter) {
      safeInvoke('set_selected_printer', { printer: selectedBwPrinter }).catch(() => {})
    }
  }, [selectedBwPrinter, isTauri])

  useEffect(() => {
    selectedColorPrinterRef.current = selectedColorPrinter
    localStorage.setItem('nearby_selected_color_printer', selectedColorPrinter)
  }, [selectedColorPrinter])

  const getJobPrinter = (colorMode?: 'bw' | 'color'): string => {
    if (colorMode === 'color') {
      return selectedColorPrinterRef.current || selectedBwPrinterRef.current
    }
    return selectedBwPrinterRef.current || selectedColorPrinterRef.current
  }

  // Desktop-only initialization (safely skipped in Web Browser)
  useEffect(() => {
    if (!isTauri) return
    safeInvoke<string>('get_printer_name')
      .then(setDeviceName)
      .catch(() => {})
    safeInvoke<RelayStatus>('get_relay_status')
      .then(status => {
        setRelayStatus(status)
        setRelayHost(status.host)
        setRelayWarning(status.warning)
      })
      .catch(() => {})
    safeInvoke('start_discovery').catch(() => {})
    safeInvoke<DiscoveredHost[]>('get_discovered_hosts')
      .then(setDiscoveredHosts)
      .catch(() => {})
    safeInvoke<boolean>('check_firewall_status')
      .then(setFirewallOk)
      .catch(() => {})
    safeInvoke<{ ip: string; all_ips: string[]; hostname: string; hostname_url: string }>(
      'get_network_details'
    )
      .then(net => {
        setHostnameUrl(net.hostname_url)
        if (net.all_ips && net.all_ips.length > 0) {
          setLocalIps(net.all_ips)
          if (!selectedIp || !net.all_ips.includes(selectedIp)) {
            const best = net.ip || net.all_ips[0]
            setSelectedIp(best)
            localStorage.setItem('nearby_selected_ip', best)
          }
        }
      })
      .catch(() => {})
  }, [isTauri])

  // Desktop-only event listeners (safely skipped in Web Browser)
  useEffect(() => {
    if (!isTauri) return
    let unlistenHosts: (() => void) | undefined
    let unlistenRelay: (() => void) | undefined
    let cancelled = false

    safeListen<DiscoveredHost[]>('discovered-hosts', payload => {
      if (!cancelled) setDiscoveredHosts(payload)
    })
      .then(fn => {
        if (cancelled) fn()
        else unlistenHosts = fn
      })
      .catch(() => {})

    safeListen<string>('relay-warning', payload => {
      if (!cancelled) setRelayWarning(payload)
    })
      .then(fn => {
        if (cancelled) fn()
        else unlistenRelay = fn
      })
      .catch(() => {})

    return () => {
      cancelled = true
      unlistenHosts?.()
      unlistenRelay?.()
    }
  }, [isTauri])

  // Cloud Print Job Execution (Desktop hardware required for direct print)
  const handleAcceptCloudJob = async (job: PrintJob) => {
    if (!job.file_url) return

    if (!isTauri) {
      showNotice(
        'info',
        'Direct USB/LAN printing requires NEPrint Desktop on your shop PC. You can preview or download the document here in NEPrint Web.'
      )
      return
    }

    if (!isTrustedStorageUrl(job.file_url, SUPABASE_URL)) {
      showNotice('error', 'Blocked untrusted document URL for security protection.')
      return
    }

    const targetPrinter = getJobPrinter(job.color_mode)
    if (!targetPrinter) {
      showNotice('error', 'Please select a physical printer in Dual Printer Assignment first.')
      return
    }

    if (inFlight.current.has(job.id)) return
    inFlight.current.add(job.id)

    setJobs(prev =>
      prev.map(j =>
        j.id === job.id
          ? { ...j, status: 'printing', message: `Printing on ${targetPrinter}…` }
          : j
      )
    )

    try {
      // Optimistically mark as processing in Supabase (non-fatal if status enum differs)
      if (job.cloud_job_id) {
        await supabase
          .from('print_jobs')
          .update({ status: 'processing' })
          .eq('id', job.cloud_job_id)
      }

      // 1. Download verified file from Supabase Storage
      const res = await fetch(job.file_url)
      if (!res.ok) throw new Error(`Download failed (${res.status})`)
      const arrayBuffer = await res.arrayBuffer()
      const bytes = Array.from(new Uint8Array(arrayBuffer))

      // 2. Submit to NEPrint Desktop local print engine
      const lowerName = job.name.toLowerCase()
      const lowerUrl = job.file_url.toLowerCase()
      const isPdf = lowerName.endsWith('.pdf') || lowerUrl.includes('.pdf')
      const isPng = lowerName.endsWith('.png') || lowerUrl.includes('.png')
      const contentType = isPdf ? 'application/pdf' : isPng ? 'image/png' : 'image/jpeg'

      const localJobId = await safeInvoke<number>(
        'submit_cloud_job',
        {
          customer: job.customer || job.user,
          filename: job.name,
          data: bytes,
          contentType,
          copies: 1,
          colorMode: job.color_mode || 'bw',
        },
        'Cloud-to-local printing'
      )

      // 3. Execute physical print BEFORE marking job as printed
      await safeInvoke('print_file', { jobId: localJobId, printer: targetPrinter }, 'Direct printing')

      // 4. Mark printed in Supabase ONLY after physical print succeeds
      if (job.cloud_job_id) {
        await supabase
          .from('print_jobs')
          .update({ status: 'printed' })
          .eq('id', job.cloud_job_id)

        // 5. Immediately delete temporary customer file from storage
        await deleteTempDoc(job.file_url)
      }

      setJobs(prev =>
        prev.map(j =>
          j.id === job.id
            ? { ...j, status: 'completed', message: `Printed on ${targetPrinter}` }
            : j
        )
      )
      showNotice('success', `Printed "${job.name}" on ${targetPrinter}.`)
    } catch (err: unknown) {
      const msg =
        err instanceof DesktopRequiredError
          ? err.message
          : err instanceof Error
            ? err.message
            : String(err)

      // Record failure cleanly without marking printed
      if (job.cloud_job_id) {
        await supabase
          .from('print_jobs')
          .update({ status: 'pending' })
          .eq('id', job.cloud_job_id)
      }

      setJobs(prev =>
        prev.map(j =>
          j.id === job.id ? { ...j, status: 'error', message: `Print failed: ${msg}` } : j
        )
      )
      showNotice('error', `Print failed for "${job.name}": ${msg}`)
    } finally {
      inFlight.current.delete(job.id)
    }
  }

  // Supabase Direct Query + 3-Second Polling + Realtime Subscription
  useEffect(() => {
    const activeShopId = sanitizeShopId(shopId)
    if (!activeShopId) {
      setSupabaseError('Shop ID is not configured yet. Configure your shop profile to receive cloud jobs.')
      return
    }

    setSupabaseError(null)

    const fetchCloudJobs = async () => {
      try {
        const { data, error } = await supabase
          .from('print_jobs')
          .select('*')
          .eq('shop_unique_id', activeShopId)
          .order('created_at', { ascending: false })
          .limit(60)

        if (error) {
          setSupabaseError(error.message || 'Unable to query print queue')
          return
        }

        setSupabaseError(null)

        if (data) {
          const mappedJobs: PrintJob[] = (data as CloudPrintJob[]).map(cj => {
            const fileUrl = cj.file_url || ''
            const customerName = cj.customer_name || 'Customer'
            const rawFileName = fileUrl
              ? fileUrl.split('/').pop()?.split('?')[0] || 'document.pdf'
              : 'document.pdf'
            let decodedName = rawFileName
            try {
              decodedName = decodeURIComponent(rawFileName)
            } catch {}
            const isColor = /color/i.test(customerName)
            const isCard = /cr80|idcard/i.test(customerName) || /idcard/i.test(decodedName)
            const mappedStatus = mapCloudStatus(cj.status)

            return {
              id: `cloud_${cj.id}`,
              cloud_job_id: String(cj.id),
              name: decodedName,
              device: `NEPrint Upload · ${customerName}`,
              user: customerName,
              pages: 1,
              bytes: 0,
              format: decodedName.toLowerCase().endsWith('.pdf') ? 'pdf' : 'image',
              status: mappedStatus,
              message:
                mappedStatus === 'pending'
                  ? `Waiting in queue · ${customerName}`
                  : `Status: ${statusLabel[mappedStatus]}`,
              printer: '',
              file_url: fileUrl,
              channel: 'cloud' as const,
              customer: customerName,
              color_mode: isColor ? ('color' as const) : ('bw' as const),
              is_card: isCard,
              created_at: cj.created_at,
            }
          })

          setJobs(prev => {
            const wifiJobs = prev.filter(j => j.channel !== 'cloud')
            const prevMap = new Map(prev.map(j => [j.id, j]))

            const mergedCloud = mappedJobs.map(incoming => {
              const existing = prevMap.get(incoming.id)
              // Preserve local in-flight printing or error detail while active
              if (existing && (inFlight.current.has(incoming.id) || existing.status === 'error')) {
                if (incoming.status === 'pending') {
                  return existing
                }
              }
              return incoming
            })

            const prevPendingIds = new Set(
              prev
                .filter(j => j.channel === 'cloud' && j.status === 'pending')
                .map(j => j.cloud_job_id)
            )
            const newlyArrivedPending = mergedCloud.filter(
              j => j.status === 'pending' && !prevPendingIds.has(j.cloud_job_id)
            )

            if (newlyArrivedPending.length > 0 && prev.length > 0) {
              playDoorbellChime()
            }

            if (isTauri && autoPrintCloudRef.current) {
              newlyArrivedPending.forEach(job => {
                if (!inFlight.current.has(job.id)) {
                  handleAcceptCloudJob(job)
                }
              })
            }

            return [...mergedCloud, ...wifiJobs]
          })
        }
      } catch (err: unknown) {
        setSupabaseError(err instanceof Error ? err.message : String(err))
      }
    }

    fetchCloudJobs()
    const pollInterval = setInterval(fetchCloudJobs, 3000)

    const channel = supabase
      .channel(`neprint-shop-${activeShopId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'print_jobs',
          filter: `shop_unique_id=eq.${activeShopId}`,
        },
        payload => {
          if (payload.eventType === 'INSERT' || payload.eventType === 'DELETE') {
            fetchCloudJobs()
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as CloudPrintJob
            setJobs(prev =>
              prev.map(j => {
                if (j.cloud_job_id === String(updated.id)) {
                  const nextStatus = mapCloudStatus(updated.status)
                  return {
                    ...j,
                    status: nextStatus,
                    message: `Updated to ${statusLabel[nextStatus]}`,
                  }
                }
                return j
              })
            )
          }
        }
      )
      .subscribe(status => {
        setIsCloudConnected(status === 'SUBSCRIBED')
      })

    return () => {
      clearInterval(pollInterval)
      supabase.removeChannel(channel)
    }
  }, [shopId, isTauri])

  // Supabase Auth Session + Load Shop by user_id
  useEffect(() => {
    const syncShopForUser = async (session: Session | null) => {
      setAuthSession(session)
      if (!session?.user) {
        setAuthLoading(false)
        return
      }
      try {
        const { data: userShop } = await supabase
          .from('shops')
          .select('*')
          .eq('user_id', session.user.id)
          .maybeSingle()

        if (userShop && (userShop as ShopRecord).shop_unique_id) {
          const rec = userShop as ShopRecord
          setShopId(rec.shop_unique_id)
          setShopName(rec.shop_name || '')
          setOwnerName(rec.owner_name || '')
          setShopLocked(true)
          setShowShopModal(false)
          localStorage.setItem('nearby_shop_unique_id', rec.shop_unique_id)
          localStorage.setItem('nearby_shop_name', rec.shop_name || '')
          localStorage.setItem('nearby_owner_name', rec.owner_name || '')
          localStorage.setItem('nearby_shop_configured', 'true')
          localStorage.setItem('nearby_shop_locked', 'true')
        }
      } catch {
        // Fallback if user_id column isn't migrated yet
      } finally {
        setAuthLoading(false)
      }
    }

    supabase.auth.getSession().then(({ data }) => {
      syncShopForUser(data.session)
    })

    const { data: authSub } = supabase.auth.onAuthStateChange((_event, session) => {
      syncShopForUser(session)
    })

    return () => {
      authSub.subscription.unsubscribe()
    }
  }, [])

  // Counter Heartbeat: Updates shops.last_active_at every 30s while authenticated
  useEffect(() => {
    const activeShopId = sanitizeShopId(shopId)
    if (!activeShopId || !authSession?.user) return

    const sendHeartbeat = async () => {
      try {
        await supabase
          .from('shops')
          .update({ last_active_at: new Date().toISOString() })
          .eq('shop_unique_id', activeShopId)
      } catch {
        // Ignore transient network errors
      }
    }

    sendHeartbeat()
    const hb = setInterval(sendHeartbeat, 30_000)
    return () => clearInterval(hb)
  }, [shopId, authSession?.user?.id])

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setAuthError('')
    setAuthMessage('')
    setAuthBusy(true)
    try {
      if (authMode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: authEmail.trim(),
          password: authPassword,
        })
        if (error) throw error
      } else if (authMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: authEmail.trim(),
          password: authPassword,
        })
        if (error) throw error
        if (!data.session) {
          setAuthMessage('Account created. Check your inbox to verify your email, then sign in.')
          setAuthMode('login')
        }
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(authEmail.trim(), {
          redirectTo: `${window.location.origin}/shop-panel`,
        })
        if (error) throw error
        setAuthMessage('Password recovery email sent. Check your inbox for the reset link.')
        setAuthMode('login')
      }
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed')
    } finally {
      setAuthBusy(false)
    }
  }

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    setAuthSession(null)
    setShowSettings(false)
    setJobs([])
  }

  const handleSaveShop = async () => {
    const trimmedShopName = shopName.trim()
    if (!trimmedShopName) {
      showNotice('error', 'Please enter your Shop Display Name.')
      return
    }
    let cleanId = sanitizeShopId(shopId)
    if (!cleanId) {
      cleanId = sanitizeShopId(trimmedShopName)
    }
    if (!cleanId) cleanId = 'shop_' + Math.floor(1000 + Math.random() * 9000)

    const cleanUrl = sanitizePublicAppUrl(publicAppUrl)
    setIsSavingShop(true)
    try {
      localStorage.setItem('nearby_shop_unique_id', cleanId)
      localStorage.setItem('nearby_shop_name', trimmedShopName)
      localStorage.setItem('nearby_owner_name', ownerName.trim())
      localStorage.setItem('nearby_public_app_url', cleanUrl)
      localStorage.setItem('nearby_shop_configured', 'true')
      localStorage.setItem('nearby_shop_locked', 'true')
      setShopId(cleanId)
      setShopName(trimmedShopName)
      setPublicAppUrl(cleanUrl)
      setShopLocked(true)

      const fullPayload: Record<string, unknown> = {
        shop_unique_id: cleanId,
        shop_name: trimmedShopName,
        owner_name: ownerName.trim() || 'Store Counter',
        last_active_at: new Date().toISOString(),
      }
      if (authSession?.user?.id) {
        fullPayload.user_id = authSession.user.id
      }

      let { error } = await supabase
        .from('shops')
        .upsert(fullPayload, { onConflict: 'shop_unique_id' })

      if (error && (error.message?.includes('user_id') || error.message?.includes('last_active_at'))) {
        const fallback = await supabase.from('shops').upsert(
          {
            shop_unique_id: cleanId,
            shop_name: trimmedShopName,
            owner_name: ownerName.trim() || 'Store Counter',
          },
          { onConflict: 'shop_unique_id' }
        )
        error = fallback.error
      }

      if (error) throw error

      showNotice('success', 'Shop profile saved and synchronized with NEPrint Cloud.')
      setShowShopModal(false)
    } catch (err: unknown) {
      showNotice(
        'error',
        `Could not save shop profile: ${err instanceof Error ? err.message : String(err)}`
      )
    } finally {
      setIsSavingShop(false)
    }
  }

  const handleFixFirewall = async () => {
    if (!isTauri) {
      showNotice('info', 'Windows Firewall configuration is only available in NEPrint Desktop.')
      return
    }
    setIsFixingFirewall(true)
    setFirewallStatus('')
    try {
      const res = await safeInvoke<string>('fix_windows_firewall')
      setFirewallStatus(res)
      const ok = await safeInvoke<boolean>('check_firewall_status')
      setFirewallOk(ok)
    } catch (err: unknown) {
      setFirewallStatus(`Error: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setIsFixingFirewall(false)
    }
  }

  const serverIp = (() => {
    try {
      if (!serverUrl) return ''
      const match = serverUrl.match(/:\/\/([^:/]+)/)
      return match ? match[1] : ''
    } catch {
      return ''
    }
  })()

  const activeIp =
    selectedIp && localIps.includes(selectedIp)
      ? selectedIp
      : localIps.find(ip => ip !== '127.0.0.1') || serverIp || localIps[0] || '127.0.0.1'

  const localPortalUrl =
    useHostnameQr && hostnameUrl
      ? hostnameUrl
      : activeIp !== '127.0.0.1'
        ? `http://${activeIp}:${activePort}/portal`
        : serverUrl
          ? `${serverUrl.replace(/\/$/, '')}/portal`
          : `http://localhost:${activePort}/portal`

  const cleanShop = sanitizeShopId(shopId) || 'my_shop'
  const permanentCustomerUrl = `${sanitizePublicAppUrl(publicAppUrl)}/upload?shop=${cleanShop}`
  const wirelessIppUrl = `ipp://${activeIp}:${activePort}/ipp/print`

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(permanentCustomerUrl)
      setCopiedLink(true)
      setTimeout(() => setCopiedLink(false), 2200)
    } catch {
      showNotice('error', 'Clipboard copy was blocked by the browser.')
    }
  }

  const handleCopyLocalLink = async () => {
    try {
      await navigator.clipboard.writeText(localPortalUrl)
      setCopiedLocalLink(true)
      setTimeout(() => setCopiedLocalLink(false), 2200)
    } catch {}
  }

  const handleCopyIpp = async () => {
    try {
      await navigator.clipboard.writeText(wirelessIppUrl)
      setCopiedIpp(true)
      setTimeout(() => setCopiedIpp(false), 2200)
    } catch {}
  }

  const handleDownloadCloudQr = () => {
    const ok = downloadQrSvgAsPng(
      'permanent-counter-qr',
      `NEPrint_QR_${cleanShop}.png`,
      shopName || 'NEPrint Counter',
      permanentCustomerUrl
    )
    if (ok) {
      showNotice('success', 'Customer upload QR downloaded as PNG.')
    }
  }

  const handlePrintLocalQrCard = () => {
    setPrintStandeeType('wifi')
    setTimeout(() => window.print(), 150)
  }

  const handlePrintPermanentQrCard = () => {
    setPrintStandeeType('cloud')
    setTimeout(() => window.print(), 150)
  }

  const maybeAutoPrint = (job: PrintJob) => {
    if (!isTauri) return
    const isWeb = job.channel === 'web'
    const allowed = isWeb ? autoPrintWebRef.current : autoPrintWifiRef.current
    if (!allowed) return
    if (job.bytes <= 0 || job.status !== 'pending') return
    if (inFlight.current.has(job.id)) return
    const printer = getJobPrinter(job.color_mode)
    if (!printer) return
    inFlight.current.add(job.id)
    safeInvoke('print_file', { jobId: Number(job.id), printer })
      .catch(e => console.error('Auto print failed:', e))
      .finally(() => inFlight.current.delete(job.id))
  }

  const upsertJob = (job: PrintJob) => {
    setJobs(prev =>
      prev.some(j => j.id === job.id)
        ? prev.map(j => (j.id === job.id ? job : j))
        : [job, ...prev]
    )
    maybeAutoPrint(job)
  }

  // Listen for local IPP & Web Print events (Desktop only)
  useEffect(() => {
    if (!isTauri) return
    const unlisteners: (() => void)[] = []
    let cancelled = false

    const register = (event: string) => {
      safeListen<PrintJob>(event, payload => {
        if (cancelled) return
        upsertJob(payload)
      })
        .then(fn => {
          if (cancelled) fn()
          else unlisteners.push(fn)
        })
        .catch(() => {})
    }

    register('new-print-job')
    register('job_updated')

    return () => {
      cancelled = true
      unlisteners.forEach(fn => fn())
    }
  }, [isTauri])

  // Poll desktop server status & local printer list (Desktop only)
  const refreshStatus = useCallback(async () => {
    if (!isTauri) return
    try {
      let running = false
      let url = ''
      let error = ''
      try {
        const bs = await safeInvoke<{
          broadcasting?: boolean
          running?: boolean
          url?: string
          last_error?: string
          error?: string
        }>('get_broadcast_status')
        running = bs.broadcasting ?? bs.running ?? false
        url = bs.url || ''
        error = bs.last_error || bs.error || ''
      } catch {
        const s = await safeInvoke<{
          running?: boolean
          broadcasting?: boolean
          url?: string
          error?: string
          last_error?: string
        }>('get_server_status')
        running = s.running ?? s.broadcasting ?? false
        url = s.url || ''
        error = s.error || s.last_error || ''
      }
      setIsBroadcasting(running)
      setServerUrl(url)
      setBroadcastError(error)
    } catch {
      // Desktop service unavailable
    }
  }, [isTauri])

  const refreshPrinters = useCallback(async () => {
    if (!isTauri) {
      setIsFetchingPrinters(false)
      return
    }
    setIsFetchingPrinters(true)
    try {
      let list: PrinterInfo[] = []
      try {
        list = await safeInvoke<PrinterInfo[]>('get_printers')
      } catch {
        list = await safeInvoke<PrinterInfo[]>('get_available_printers')
      }
      setAvailablePrinters(list)

      const usable = list.filter(p => !p.isSelf)
      if (usable.length > 0) {
        const isVirtual = (name: string) => /pdf|onenote|fax|xps/i.test(name)
        const physical = usable.filter(p => !isVirtual(p.name))

        if (
          !selectedBwPrinter ||
          !usable.some(p => p.name === selectedBwPrinter) ||
          isVirtual(selectedBwPrinter)
        ) {
          const hpLaserJet = usable.find(p => /laserjet/i.test(p.name))
          const defaultBw =
            hpLaserJet?.name ||
            physical.find(p => p.online)?.name ||
            physical[0]?.name ||
            usable.find(p => p.online)?.name ||
            usable[0].name
          setSelectedBwPrinter(defaultBw)
        }
        if (!selectedColorPrinter || !usable.some(p => p.name === selectedColorPrinter)) {
          const colorPrn = physical.find(p => /epson|canon|color|inktank/i.test(p.name))
          if (colorPrn) {
            setSelectedColorPrinter(colorPrn.name)
          }
        }
      }
    } catch {
      // Skip errors cleanly
    } finally {
      setIsFetchingPrinters(false)
    }
  }, [isTauri, selectedBwPrinter, selectedColorPrinter])

  const refreshAll = async () => {
    setIsRefreshing(true)
    if (isTauri) {
      await Promise.all([refreshStatus(), refreshPrinters()])
      try {
        const net = await safeInvoke<{ running?: boolean; port?: number }>('get_network_status').catch(
          () => null
        )
        if (net && !net.running) {
          await safeInvoke('toggle_broadcast', { enable: true })
          await refreshStatus()
        }
      } catch {}
    }
    setIsRefreshing(false)
  }

  useEffect(() => {
    if (!isTauri) return
    refreshAll()
    const interval = setInterval(refreshStatus, 4000)
    return () => clearInterval(interval)
  }, [isTauri])

  const toggleBroadcast = async () => {
    if (!isTauri) {
      showNotice('info', 'Local Wi-Fi IPP broadcast requires NEPrint Desktop.')
      return
    }
    try {
      const next = !isBroadcasting
      await safeInvoke('toggle_broadcast', { enable: next })
      await refreshStatus()
    } catch (e: unknown) {
      setBroadcastError(e instanceof Error ? e.message : String(e))
    }
  }

  const savePrinterName = async () => {
    if (!isTauri || !deviceName.trim()) return
    setIsSavingName(true)
    try {
      await safeInvoke('update_printer_name', { name: deviceName.trim() })
      showNotice('success', `Broadcast printer name updated to "${deviceName.trim()}".`)
    } catch (e: unknown) {
      showNotice('error', e instanceof Error ? e.message : String(e))
    } finally {
      setIsSavingName(false)
    }
  }

  const handleOpenLocalFile = async (filePath?: string) => {
    if (!filePath) return
    try {
      await safeOpenPath(filePath)
    } catch (err: unknown) {
      showNotice('error', err instanceof Error ? err.message : 'Unable to open local file.')
    }
  }

  const handleOpenCloudDoc = (fileUrl?: string) => {
    if (!fileUrl) return
    if (!isTrustedStorageUrl(fileUrl, SUPABASE_URL)) {
      showNotice('error', 'Document link failed origin security validation.')
      return
    }
    openSafeExternalUrl(fileUrl)
  }

  const handleAcceptLocalJob = async (job: PrintJob) => {
    if (!isTauri) {
      showNotice('info', 'Local printer dispatch requires NEPrint Desktop.')
      return
    }
    const printer = getJobPrinter(job.color_mode)
    if (!printer) {
      showNotice('error', 'Please select a physical printer first.')
      return
    }
    if (inFlight.current.has(job.id)) return
    inFlight.current.add(job.id)
    try {
      await safeInvoke('print_file', { jobId: Number(job.id), printer })
    } catch (e: unknown) {
      showNotice('error', `Print failed: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      inFlight.current.delete(job.id)
    }
  }

  const handleRejectJob = async (job: PrintJob) => {
    if (job.channel === 'cloud') {
      if (job.cloud_job_id) {
        try {
          await supabase
            .from('print_jobs')
            .update({ status: 'rejected' })
            .eq('id', job.cloud_job_id)

          if (job.file_url) {
            await deleteTempDoc(job.file_url)
          }
        } catch (e) {
          console.warn('Reject error:', e)
        }
      }
      setJobs(prev =>
        prev.map(j => (j.id === job.id ? { ...j, status: 'canceled', message: 'Rejected' } : j))
      )
    } else if (isTauri) {
      safeInvoke('cancel_job', { jobId: Number(job.id) }).catch(() => {})
    }
  }

  const handleRejectAllPending = async () => {
    const pendingList = jobs.filter(j => j.status === 'pending')
    if (pendingList.length === 0 || isRejectingAll) return
    setIsRejectingAll(true)
    try {
      const cloudJobs = pendingList.filter(j => j.channel === 'cloud' && j.cloud_job_id)
      const cloudIds = cloudJobs.map(j => j.cloud_job_id as string)
      if (cloudIds.length > 0) {
        await supabase.from('print_jobs').update({ status: 'rejected' }).in('id', cloudIds)
        await Promise.all(
          cloudJobs.map(j => (j.file_url ? deleteTempDoc(j.file_url) : Promise.resolve(false)))
        )
      }

      if (isTauri) {
        const localJobs = pendingList.filter(j => j.channel !== 'cloud')
        for (const lj of localJobs) {
          await safeInvoke('cancel_job', { jobId: Number(lj.id) }).catch(() => {})
        }
      }

      const rejectedIds = new Set(pendingList.map(j => j.id))
      setJobs(prev =>
        prev.map(j =>
          rejectedIds.has(j.id) ? { ...j, status: 'canceled', message: 'Rejected (Bulk)' } : j
        )
      )
      showNotice('success', `Cleared ${pendingList.length} pending job(s) and deleted temporary files.`)
    } catch (err: unknown) {
      showNotice('error', `Bulk clear failed: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setIsRejectingAll(false)
    }
  }

  const selectRelayHost = async (chosen: string) => {
    if (!isTauri) {
      showNotice('info', 'LAN Printer Relay requires NEPrint Desktop.')
      return
    }
    if (isSavingRelay) return
    setIsSavingRelay(true)
    setRelayResult(null)
    try {
      const next = await safeInvoke<RelayStatus>('set_relay_host', { host: chosen })
      setRelayStatus(next)
      setRelayHost(next.host)
      setRelayWarning(next.warning)
      setRelayResult({
        ok: true,
        message: chosen ? `Relay forwarding enabled to ${chosen}` : 'Relay forwarding disabled.',
      })
    } catch (err: unknown) {
      setRelayResult({ ok: false, message: err instanceof Error ? err.message : String(err) })
    } finally {
      setIsSavingRelay(false)
    }
  }

  // Queue KPI counts
  const usablePrinters = availablePrinters.filter(p => !p.isSelf)
  const pendingJobs = jobs.filter(j => j.status === 'pending')
  const processingJobs = jobs.filter(j => j.status === 'printing')
  const printedJobs = jobs.filter(j => j.status === 'completed')
  const issueJobs = jobs.filter(j => j.status === 'error' || j.status === 'canceled')

  const filteredJobs = jobs.filter(j => {
    if (queueFilter === 'pending') return j.status === 'pending' || j.status === 'printing'
    if (queueFilter === 'completed') return j.status === 'completed'
    if (queueFilter === 'issues') return j.status === 'error' || j.status === 'canceled'
    if (queueFilter === 'cloud') return j.channel === 'cloud'
    if (queueFilter === 'wifi') return j.channel !== 'cloud'
    return true
  })

  if (authLoading) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center gap-5">
        <div className="w-[80px] h-[80px] rounded-[20px] bg-white flex items-center justify-center shadow-xl border border-border">
          <div className="loader"></div>
        </div>
        <div className="text-center">
          <div className="text-sm font-bold tracking-tight">
            Loading {isTauri ? 'NEPrint Desktop' : 'NEPrint Web'}…
          </div>
          <div className="text-[11px] text-muted-foreground tracking-[0.1em] mt-1">
            PRINT SMART. PRINT ANYWHERE.
          </div>
        </div>
      </div>
    )
  }

  if (!authSession) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-card border border-border rounded-2xl p-6 shadow-xl flex flex-col gap-5">
          <div className="flex items-center justify-between">
            <BrandMark product={isTauri ? 'Desktop' : 'Web'} size="md" showTagline />
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setTheme(t => (t === 'light' ? 'dark' : 'light'))}
              className="h-9 w-9"
              title="Toggle theme"
              aria-label="Toggle theme"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-1 bg-muted p-1 rounded-xl border border-border text-xs">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login')
                setAuthError('')
                setAuthMessage('')
              }}
              className={`py-2 rounded-lg font-semibold transition-all cursor-pointer ${
                authMode === 'login'
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('signup')
                setAuthError('')
                setAuthMessage('')
              }}
              className={`py-2 rounded-lg font-semibold transition-all cursor-pointer ${
                authMode === 'signup'
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Create Account
            </button>
          </div>

          {authError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 text-xs font-medium"
            >
              {authError}
            </div>
          )}
          {authMessage && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-medium">
              {authMessage}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="shop-email" className="text-xs font-semibold">
                Shop Owner Email
              </label>
              <Input
                id="shop-email"
                type="email"
                required
                autoComplete="email"
                value={authEmail}
                onChange={e => setAuthEmail(e.target.value)}
                placeholder="owner@printshop.com"
                className="h-10 text-xs"
              />
            </div>

            {authMode !== 'reset' && (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="shop-password" className="text-xs font-semibold">
                    Password
                  </label>
                  {authMode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('reset')
                        setAuthError('')
                        setAuthMessage('')
                      }}
                      className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <Input
                  id="shop-password"
                  type="password"
                  required
                  minLength={6}
                  autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                  value={authPassword}
                  onChange={e => setAuthPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="h-10 text-xs"
                />
              </div>
            )}

            <Button
              type="submit"
              disabled={authBusy}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs h-10 mt-1"
            >
              {authBusy
                ? 'Please wait…'
                : authMode === 'login'
                  ? 'Sign In to NEPrint Counter'
                  : authMode === 'signup'
                    ? 'Register Print Shop'
                    : 'Send Password Reset Link'}
            </Button>

            {authMode === 'reset' && (
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login')
                  setAuthError('')
                  setAuthMessage('')
                }}
                className="text-xs text-muted-foreground hover:text-foreground text-center cursor-pointer"
              >
                Back to Sign In
              </button>
            )}
          </form>

          <div className="flex items-center justify-between pt-3 border-t border-border text-xs text-muted-foreground">
            <button
              type="button"
              onClick={() => navigateTo('/')}
              className="hover:text-foreground transition-colors cursor-pointer"
            >
              NEPrint Upload Portal
            </button>
            <button
              type="button"
              onClick={() => navigateTo('/admin')}
              className="hover:text-foreground transition-colors cursor-pointer"
            >
              NEPrint Control
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <>
      <div
        id="app-main-ui"
        className="min-h-screen bg-background text-foreground flex flex-col transition-colors duration-200"
      >
        {/* Top Bar Contract: Brand — Nav Links — Primary Actions */}
        <header className="border-b border-border bg-card/90 backdrop-blur-md sticky top-0 z-30 px-4 sm:px-6 py-3">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
            <BrandMark product={isTauri ? 'Desktop' : 'Web'} size="sm" />

            <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-muted-foreground">
              <button
                type="button"
                onClick={() => navigateTo('/')}
                className="hover:text-foreground transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                NEPrint Upload
              </button>
              <span className="text-foreground font-semibold whitespace-nowrap shrink-0">
                Shop Dashboard
              </span>
              <button
                type="button"
                onClick={() => navigateTo('/admin')}
                className="hover:text-foreground transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                NEPrint Control
              </button>
            </nav>

            <div className="flex items-center gap-1.5 shrink-0">
              {isTauri && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={refreshAll}
                  disabled={isRefreshing}
                  title="Refresh printers & status"
                  aria-label="Refresh printers"
                  className="h-9 w-9"
                >
                  <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setTheme(t => (t === 'light' ? 'dark' : 'light'))}
                className="h-9 w-9"
                title="Toggle theme"
                aria-label="Toggle theme"
              >
                {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowHelpModal(true)}
                className="gap-1.5 h-9 font-medium whitespace-nowrap"
              >
                <HelpCircle className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span className="hidden sm:inline">Help</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowSettings(true)}
                className="gap-1.5 h-9 font-medium whitespace-nowrap"
              >
                <Settings className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>Settings</span>
              </Button>
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-6xl mx-auto w-full flex flex-col gap-5 px-4 sm:px-6 py-5">
          {/* Inline Notification Banner */}
          {notice && (
            <div
              role="status"
              className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
                notice.type === 'error'
                  ? 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400'
                  : notice.type === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
                    : 'bg-blue-500/10 border-blue-500/30 text-blue-700 dark:text-blue-300'
              }`}
            >
              <div className="flex items-center gap-2">
                {notice.type === 'error' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                ) : notice.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <Info className="w-4 h-4 shrink-0" />
                )}
                <span>{notice.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notification"
                className="opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Shop Identity Strip + Environment Context */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl font-bold tracking-tight">
                  {shopName || 'Configure Your Shop Profile'}
                </h1>
                {!shopName && (
                  <button
                    type="button"
                    onClick={() => setShowShopModal(true)}
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Set Shop Name &amp; ID
                  </button>
                )}
              </div>
              <div className="text-xs text-muted-foreground mt-0.5 flex items-center gap-2 flex-wrap">
                {ownerName && <span>{ownerName}</span>}
                {ownerName && <span aria-hidden="true">·</span>}
                <span className="font-mono text-blue-600 dark:text-blue-400">
                  {shopId || 'unassigned_id'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{isTauri ? 'NEPrint Desktop (Local + Cloud)' : 'NEPrint Web (Cloud Mode)'}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    supabaseError
                      ? 'text-red-500 font-medium'
                      : isCloudConnected
                        ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                        : 'text-amber-600 dark:text-amber-400 font-medium'
                  }
                >
                  {supabaseError
                    ? 'Sync Error'
                    : isCloudConnected
                      ? 'Realtime Connected'
                      : 'Polling Active'}
                </span>
              </div>
            </div>

            {/* Counter Switcher */}
            <div className="flex items-center gap-1 bg-muted p-1 rounded-xl border border-border text-xs self-start sm:self-auto">
              <button
                type="button"
                onClick={() => {
                  setCounterTab('cloud')
                  localStorage.setItem('nearby_counter_tab', 'cloud')
                }}
                className={`px-3.5 py-1.5 rounded-lg font-semibold inline-flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer ${
                  counterTab === 'cloud'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Cloud className="w-3.5 h-3.5" />
                Cloud Counter
              </button>
              <button
                type="button"
                onClick={() => {
                  setCounterTab('wifi')
                  localStorage.setItem('nearby_counter_tab', 'wifi')
                }}
                className={`px-3.5 py-1.5 rounded-lg font-semibold inline-flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer ${
                  counterTab === 'wifi'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Wifi className="w-3.5 h-3.5" />
                Local Wi-Fi / LAN
              </button>
            </div>
          </div>

          {/* Browser Mode Info Notice (Transparent Tauri vs Web separation) */}
          {!isTauri && (
            <div className="bg-card border border-blue-500/30 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-blue-600/15 text-blue-600 dark:text-blue-400 shrink-0">
                  <Monitor className="w-4 h-4" />
                </div>
                <div className="text-xs leading-relaxed">
                  <div className="font-bold text-foreground">
                    Running NEPrint Web in Browser Mode
                  </div>
                  <p className="text-muted-foreground mt-0.5">
                    Cloud print queue monitoring, realtime updates, document preview, and QR code management are active. Direct USB/LAN printer discovery and automatic counter printing require{' '}
                    <strong className="text-foreground">NEPrint Desktop</strong> installed on your shop PC.
                  </p>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowHelpModal(true)}
                className="text-xs h-9 whitespace-nowrap shrink-0"
              >
                Desktop Setup Info
              </Button>
            </div>
          )}

          {/* Print Queue Status Summary Strip (4 KPI Cards) */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-card border border-border rounded-xl p-4">
              <div className="text-xs font-medium text-muted-foreground">Pending Jobs</div>
              <div className="text-2xl font-extrabold mt-1 tabular-nums text-amber-600 dark:text-amber-400">
                {pendingJobs.length}
              </div>
            </div>
            <div className="bg-card border border-border rounded-xl p-4">
              <div className="text-xs font-medium text-muted-foreground">Processing</div>
              <div className="text-2xl font-extrabold mt-1 tabular-nums text-blue-600 dark:text-blue-400">
                {processingJobs.length}
              </div>
            </div>
            <div className="bg-card border border-border rounded-xl p-4">
              <div className="text-xs font-medium text-muted-foreground">Printed</div>
              <div className="text-2xl font-extrabold mt-1 tabular-nums text-emerald-600 dark:text-emerald-400">
                {printedJobs.length}
              </div>
            </div>
            <div className="bg-card border border-border rounded-xl p-4">
              <div className="text-xs font-medium text-muted-foreground">Failed / Rejected</div>
              <div className="text-2xl font-extrabold mt-1 tabular-nums text-muted-foreground">
                {issueJobs.length}
              </div>
            </div>
          </section>

          {/* COUNTER TAB: CLOUD COUNTER & QR */}
          {counterTab === 'cloud' && (
            <section className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold flex items-center gap-2">
                    <Cloud className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    NEPrint Cloud Counter &amp; Customer QR
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Share your permanent link or QR standee so customers can upload from any phone.
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {!shopLocked && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setShowShopModal(true)}
                      className="gap-1.5 text-xs h-9"
                    >
                      <Store className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      Set Shop ID
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleDownloadCloudQr}
                    className="gap-1.5 text-xs h-9"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download QR
                  </Button>
                  <Button
                    size="sm"
                    onClick={handlePrintPermanentQrCard}
                    className="gap-1.5 text-xs h-9 bg-blue-600 hover:bg-blue-700 text-white font-semibold"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Standee
                  </Button>
                </div>
              </div>

              <div className="flex flex-col md:flex-row items-center gap-5 pt-2 border-t border-border">
                {/* Permanent QR */}
                <div className="flex flex-col items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowQrModal(true)}
                    title="Enlarge customer upload QR code"
                    className="p-2.5 bg-white rounded-xl border border-slate-200 hover:scale-[1.02] transition-transform cursor-pointer"
                  >
                    <QRCodeSVG
                      id="permanent-counter-qr"
                      value={permanentCustomerUrl}
                      size={116}
                      level="M"
                      includeMargin={false}
                    />
                  </button>
                  <span className="text-[11px] text-muted-foreground font-medium flex items-center gap-1">
                    <QrCode className="w-3 h-3 text-blue-500" /> Tap QR to enlarge
                  </span>
                </div>

                {/* Shareable Link & Auto-Print */}
                <div className="flex flex-col gap-3.5 min-w-0 flex-1 w-full">
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-blue-500" /> Customer Upload Portal Link
                    </span>
                    <div className="flex items-center gap-2">
                      <div className="font-mono text-xs bg-muted border border-border px-3 py-2 rounded-lg text-blue-600 dark:text-blue-400 font-medium select-all truncate flex-1">
                        {permanentCustomerUrl}
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleCopyLink}
                        className="h-9 px-3 text-xs gap-1.5 shrink-0"
                      >
                        {copiedLink ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedLink ? 'Copied' : 'Copy'}</span>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => navigateTo(`/upload?shop=${cleanShop}`)}
                        className="h-9 px-2.5 text-xs gap-1 shrink-0"
                        title="Open NEPrint Upload for this shop"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between p-3 rounded-xl bg-muted/60 border border-border gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold flex items-center gap-1.5">
                        <Cloud className="w-3.5 h-3.5 text-blue-500" />
                        Auto-Print Incoming Cloud Queue
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        {isTauri
                          ? 'Automatically dispatches incoming NEPrint Upload jobs to your selected printer.'
                          : 'Available when running NEPrint Desktop on your counter PC.'}
                      </p>
                    </div>
                    <Switch
                      checked={isTauri ? autoPrintCloud : false}
                      disabled={!isTauri}
                      onCheckedChange={setAutoPrintCloud}
                    />
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* COUNTER TAB: LOCAL WI-FI & LAN PRINTER BRIDGE */}
          {counterTab === 'wifi' && (
            <section className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold flex items-center gap-2">
                    <Wifi className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Local Wi-Fi &amp; Windows LAN Printer Bridge
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Share USB printers over local Wi-Fi / LAN without internet using NEPrint Desktop.
                  </p>
                </div>
                {isTauri && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handlePrintLocalQrCard}
                    className="gap-1.5 text-xs h-9"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Wi-Fi Standee
                  </Button>
                )}
              </div>

              {!isTauri ? (
                <div className="p-5 rounded-xl bg-muted/50 border border-border flex flex-col sm:flex-row items-start sm:items-center gap-4">
                  <div className="p-3 rounded-xl bg-blue-600/15 text-blue-600 dark:text-blue-400 shrink-0">
                    <Laptop className="w-5 h-5" />
                  </div>
                  <div className="text-xs leading-relaxed">
                    <div className="font-bold text-foreground text-sm">
                      NEPrint Desktop Required for Local Wi-Fi / LAN Printing
                    </div>
                    <p className="text-muted-foreground mt-1">
                      Web browsers cannot bind local IPP ports (8631), broadcast mDNS services, or bridge USB printers over LAN. Install and open{' '}
                      <strong className="text-foreground">NEPrint Desktop</strong> on your Windows counter PC to enable Local Wi-Fi and LAN printer sharing.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-3 pt-2 border-t border-border">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <ArrowRightLeft className="w-4 h-4 text-blue-500" />
                      <span className="text-xs font-bold">LAN Relay Target</span>
                    </div>
                    <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                      {relayStatus.forwarding
                        ? `Forwarding to ${relayStatus.host}`
                        : 'Host Mode (This PC Prints)'}
                    </span>
                  </div>

                  <div className="flex flex-col gap-2">
                    <HostOption
                      title="This PC (Share local printer over Wi-Fi / LAN)"
                      subtitle={`Broadcasting as '${deviceName || 'NEPrint Desktop'}' at ${wirelessIppUrl}`}
                      selected={!relayStatus.forwarding}
                      disabled={isSavingRelay}
                      onSelect={() => selectRelayHost('')}
                    />
                    {discoveredHosts.map(h => (
                      <HostOption
                        key={h.host}
                        title={`Send to ${h.name}`}
                        subtitle={`Windows LAN PC · ${h.ip}:${h.port}`}
                        address={h.ip}
                        selected={relayStatus.forwarding && relayStatus.host === h.host}
                        disabled={isSavingRelay}
                        onSelect={() => selectRelayHost(h.host)}
                      />
                    ))}
                  </div>

                  <div className="flex items-center gap-2 pt-1 flex-wrap">
                    <Input
                      value={relayHost}
                      onChange={e => setRelayHost(e.target.value)}
                      placeholder="Enter another Windows PC IP (e.g. 192.168.1.15)"
                      className="font-mono text-xs h-9 flex-1 min-w-[200px]"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isSavingRelay || !relayHost.trim()}
                      onClick={() => selectRelayHost(relayHost.trim())}
                      className="h-9 text-xs gap-1.5"
                    >
                      <Laptop className="w-3.5 h-3.5" />
                      Connect PC
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={relayBusy}
                      onClick={async () => {
                        setRelayBusy(true)
                        try {
                          await safeInvoke('add_to_windows')
                          showNotice('success', 'Virtual IPP printer installation launched.')
                        } catch (e: unknown) {
                          showNotice('error', e instanceof Error ? e.message : String(e))
                        } finally {
                          setRelayBusy(false)
                        }
                      }}
                      className="h-9 text-xs text-blue-600 dark:text-blue-400"
                    >
                      + Add Virtual Printer
                    </Button>
                  </div>
                  {relayResult && (
                    <div
                      className={`text-xs font-medium ${relayResult.ok ? 'text-emerald-500' : 'text-red-500'}`}
                    >
                      {relayResult.message}
                    </div>
                  )}
                  {relayWarning && <div className="text-xs text-amber-500">{relayWarning}</div>}
                </div>
              )}
            </section>
          )}

          {/* DUAL PRINTER ASSIGNMENT (Desktop active / Web clear explanation) */}
          <section className="bg-card border border-border rounded-2xl p-5 flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <Printer className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Dual Printer Assignment
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Black &amp; White and Color print jobs route automatically to their assigned physical printers.
                </p>
              </div>
              {!isTauri && (
                <span className="text-xs font-medium text-muted-foreground">
                  Managed via NEPrint Desktop
                </span>
              )}
            </div>

            {!isTauri ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="p-3.5 bg-muted/40 border border-border rounded-xl flex flex-col gap-1">
                  <span className="text-xs font-semibold">Black &amp; White Printer</span>
                  <span className="text-xs text-muted-foreground">
                    Connect via NEPrint Desktop to detect local USB/LAN LaserJet printers.
                  </span>
                </div>
                <div className="p-3.5 bg-muted/40 border border-border rounded-xl flex flex-col gap-1">
                  <span className="text-xs font-semibold">Color Printer</span>
                  <span className="text-xs text-muted-foreground">
                    Connect via NEPrint Desktop to route color photo &amp; form jobs automatically.
                  </span>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="p-3.5 bg-muted/40 border border-border rounded-xl flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">
                      B&amp;W Printer (LaserJet)
                    </span>
                    <span className="text-[11px] text-muted-foreground">Standard Docs</span>
                  </div>
                  <select
                    value={selectedBwPrinter}
                    onChange={e => setSelectedBwPrinter(e.target.value)}
                    disabled={isFetchingPrinters}
                    className="w-full text-xs font-medium bg-background border border-border rounded-lg p-2.5 outline-none text-foreground cursor-pointer focus:ring-2 focus:ring-blue-500/20"
                  >
                    {usablePrinters.length === 0 && <option value="">No printers detected</option>}
                    {usablePrinters.map(p => (
                      <option key={p.name} value={p.name}>
                        {p.name} {p.online ? '(Online)' : '(Offline)'}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="p-3.5 bg-muted/40 border border-border rounded-xl flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">
                      Color Printer (InkTank)
                    </span>
                    <span className="text-[11px] text-muted-foreground">Photos &amp; Color</span>
                  </div>
                  <select
                    value={selectedColorPrinter}
                    onChange={e => setSelectedColorPrinter(e.target.value)}
                    disabled={isFetchingPrinters}
                    className="w-full text-xs font-medium bg-background border border-border rounded-lg p-2.5 outline-none text-foreground cursor-pointer focus:ring-2 focus:ring-blue-500/20"
                  >
                    <option value="">Same as B&amp;W Printer</option>
                    {usablePrinters.map(p => (
                      <option key={p.name} value={p.name}>
                        {p.name} {p.online ? '(Online)' : '(Offline)'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </section>

          {/* REALTIME PRINT QUEUE */}
          <section className="flex flex-col gap-3.5 mb-8">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold">Cloud &amp; Counter Print Queue</h2>
                <p className="text-xs text-muted-foreground">
                  Live queue synchronized via Supabase Realtime · {pendingJobs.length} waiting
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {/* Filter Tabs */}
                <div className="flex items-center gap-1 bg-muted p-1 rounded-xl border border-border text-xs overflow-x-auto max-w-full">
                  {(
                    [
                      ['all', `All (${jobs.length})`],
                      ['pending', `Pending (${pendingJobs.length + processingJobs.length})`],
                      ['completed', `Printed (${printedJobs.length})`],
                      ['issues', `Failed/Rejected (${issueJobs.length})`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setQueueFilter(key)}
                      className={`px-3 py-1.5 rounded-lg font-semibold transition-all whitespace-nowrap cursor-pointer ${
                        queueFilter === key
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  {jobs.some(j => j.channel !== 'cloud') && (
                    <button
                      type="button"
                      onClick={() => setQueueFilter('wifi')}
                      className={`px-3 py-1.5 rounded-lg font-semibold transition-all whitespace-nowrap cursor-pointer ${
                        queueFilter === 'wifi'
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Wi-Fi ({jobs.filter(j => j.channel !== 'cloud').length})
                    </button>
                  )}
                </div>

                {pendingJobs.length > 0 && (
                  <Button
                    size="sm"
                    onClick={handleRejectAllPending}
                    disabled={isRejectingAll}
                    className="h-9 px-3 text-xs bg-red-600 hover:bg-red-700 text-white font-semibold gap-1.5 whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5" />
                    {isRejectingAll ? 'Clearing…' : `Reject All (${pendingJobs.length})`}
                  </Button>
                )}
              </div>
            </div>

            {supabaseError && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 text-xs flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{supabaseError}</span>
              </div>
            )}

            {filteredJobs.length === 0 ? (
              <div className="bg-card border border-dashed border-border rounded-2xl p-10 flex flex-col items-center justify-center text-muted-foreground text-center gap-2">
                <FileText className="w-8 h-8 opacity-40" />
                <p className="text-sm font-semibold text-foreground">No print jobs in this view</p>
                <p className="text-xs max-w-md">
                  Customer uploads submitted through NEPrint Upload and local Wi-Fi print requests will appear here automatically in real time.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {filteredJobs.map(job => {
                  const targetPrinter = isTauri ? getJobPrinter(job.color_mode) : ''
                  const createdLabel = job.created_at
                    ? new Date(job.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : ''

                  return (
                    <div
                      key={job.id}
                      className="bg-card border border-border rounded-xl p-4 flex flex-col gap-3 transition-colors hover:border-blue-500/40"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-start gap-3.5 min-w-0">
                          <div className="p-2.5 bg-blue-600/10 text-blue-600 dark:text-blue-400 rounded-xl shrink-0">
                            <FileText className="w-5 h-5" />
                          </div>

                          <div className="flex flex-col min-w-0 gap-1">
                            <div className="text-sm font-semibold text-foreground truncate">
                              {job.customer ? (
                                <>
                                  <span className="text-blue-600 dark:text-blue-400 font-bold">
                                    {job.customer}
                                  </span>{' '}
                                  · {job.name}
                                </>
                              ) : (
                                job.name
                              )}
                            </div>

                            {/* Clean unboxed metadata row */}
                            <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                              <span>
                                {job.channel === 'cloud'
                                  ? 'NEPrint Upload'
                                  : job.channel === 'web'
                                    ? 'Local Portal'
                                    : 'Wi-Fi Direct'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{job.color_mode === 'color' ? 'Color' : 'Black & White'}</span>
                              {job.is_card && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>ID Card CR80</span>
                                </>
                              )}
                              {createdLabel && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">{createdLabel}</span>
                                </>
                              )}
                              {targetPrinter && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono truncate max-w-[180px]">
                                    Printer: {targetPrinter}
                                  </span>
                                </>
                              )}
                            </div>

                            {job.message && (
                              <div
                                className={`text-xs ${
                                  job.status === 'error'
                                    ? 'text-red-500 font-medium'
                                    : 'text-muted-foreground'
                                }`}
                              >
                                {job.message}
                              </div>
                            )}
                          </div>
                        </div>

                        <div
                          className={`text-xs font-bold whitespace-nowrap shrink-0 ${statusTone[job.status]}`}
                        >
                          {statusLabel[job.status]}
                        </div>
                      </div>

                      {/* Action Bar */}
                      {(job.status === 'pending' || job.status === 'error') && (
                        <div className="flex items-center justify-end gap-2 border-t border-border/60 pt-3 flex-wrap">
                          {job.file_url && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleOpenCloudDoc(job.file_url)}
                              className="gap-1.5 h-8 text-xs"
                            >
                              <ExternalLink className="w-3.5 h-3.5" /> View Document
                            </Button>
                          )}
                          {job.file_path && isTauri && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleOpenLocalFile(job.file_path)}
                              className="gap-1.5 h-8 text-xs"
                            >
                              <FolderOpen className="w-3.5 h-3.5" /> Open Local File
                            </Button>
                          )}

                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleRejectJob(job)}
                            className="text-red-500 hover:text-red-600 hover:bg-red-500/10 border-red-500/20 h-8 text-xs gap-1"
                          >
                            <X className="w-3.5 h-3.5" /> Reject
                          </Button>

                          {job.status === 'error' ? (
                            <Button
                              size="sm"
                              onClick={() =>
                                job.channel === 'cloud'
                                  ? handleAcceptCloudJob(job)
                                  : handleAcceptLocalJob(job)
                              }
                              className="h-8 text-xs bg-blue-600 hover:bg-blue-700 text-white gap-1.5 font-semibold"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> Retry Print
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              onClick={() =>
                                job.channel === 'cloud'
                                  ? handleAcceptCloudJob(job)
                                  : handleAcceptLocalJob(job)
                              }
                              className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 font-semibold"
                            >
                              <Check className="w-3.5 h-3.5" />
                              {isTauri ? 'Accept & Print' : 'Print (Requires Desktop)'}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </main>

        {/* Shop Configuration Modal */}
        {showShopModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={() => setShowShopModal(false)}
          >
            <div
              className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col p-5 gap-4"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <div className="flex items-center gap-2">
                  <Store className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  <h3 className="font-bold text-base">Permanent Shop Configuration</h3>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowShopModal(false)}
                  className="h-8 w-8"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>

              <div className="flex flex-col gap-3.5 text-xs">
                <p className="text-muted-foreground leading-relaxed">
                  Configure your permanent NEPrint counter identity. Customers scan your counter QR code to send jobs directly to this shop.
                </p>

                <div>
                  <label className="font-semibold block mb-1">
                    Shop Display Name <span className="text-red-500">*</span>
                  </label>
                  <Input
                    value={shopName}
                    onChange={e => {
                      const val = e.target.value
                      setShopName(val)
                      if (!shopLocked && (!shopId || shopId === sanitizeShopId(shopName))) {
                        setShopId(sanitizeShopId(val))
                      }
                    }}
                    placeholder="e.g. City Digital Printing"
                    className="text-xs h-9"
                    required
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-semibold">
                      Permanent Shop ID <span className="text-red-500">*</span>
                    </label>
                    {shopLocked && (
                      <span className="text-[11px] font-semibold text-amber-500 inline-flex items-center gap-1">
                        <Lock className="w-3 h-3" /> Locked
                      </span>
                    )}
                  </div>
                  <Input
                    value={shopId}
                    disabled={shopLocked}
                    onChange={e => !shopLocked && setShopId(sanitizeShopId(e.target.value))}
                    placeholder="e.g. city_digital_print"
                    className={`font-mono text-xs h-9 ${shopLocked ? 'opacity-70 cursor-not-allowed' : ''}`}
                    required
                  />
                  <span className="text-[11px] text-muted-foreground mt-1 block">
                    Upload URL:{' '}
                    <span className="font-mono text-blue-600 dark:text-blue-400">
                      {publicAppUrl}/upload?shop={shopId || 'your_shop'}
                    </span>
                  </span>
                </div>

                <div>
                  <label className="font-semibold block mb-1">Owner / Counter Name</label>
                  <Input
                    value={ownerName}
                    onChange={e => setOwnerName(e.target.value)}
                    placeholder="e.g. Rajesh Verma"
                    className="text-xs h-9"
                  />
                </div>

                <div>
                  <label className="font-semibold block mb-1">Public Web Domain (Vercel)</label>
                  <Input
                    value={publicAppUrl}
                    onChange={e => setPublicAppUrl(e.target.value)}
                    placeholder="https://your-neprint-domain.vercel.app"
                    className="font-mono text-xs h-9"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <Button variant="outline" size="sm" onClick={() => setShowShopModal(false)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handleSaveShop}
                  disabled={isSavingShop}
                  className="bg-blue-600 hover:bg-blue-700 text-white font-semibold gap-1.5"
                >
                  {isSavingShop ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  Save &amp; Sync
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Enlarged QR Modal */}
        {showQrModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
            onClick={() => setShowQrModal(false)}
          >
            <div
              className="bg-card border border-border rounded-2xl shadow-2xl p-6 flex flex-col items-center gap-4 max-w-sm w-full text-center"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center justify-between w-full">
                <span className="font-bold text-sm text-foreground">
                  {shopName || 'NEPrint Counter'}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowQrModal(false)}
                  className="h-8 w-8"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>

              <div className="p-3.5 bg-white rounded-2xl border border-slate-200">
                <QRCodeSVG
                  id="modal-cloud-qr"
                  value={permanentCustomerUrl}
                  size={220}
                  level="M"
                  includeMargin={false}
                />
              </div>

              <div className="flex flex-col gap-1.5 w-full">
                <span className="text-xs font-semibold text-muted-foreground">
                  NEPrint Upload Permanent Counter QR
                </span>
                <div className="font-mono text-xs px-3 py-2 rounded-lg select-all break-all text-blue-600 dark:text-blue-400 bg-muted">
                  {permanentCustomerUrl}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 w-full pt-1">
                <Button variant="outline" size="sm" onClick={handleCopyLink} className="text-xs">
                  {copiedLink ? 'Copied' : 'Copy'}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadCloudQr}
                  className="text-xs"
                >
                  PNG
                </Button>
                <Button
                  size="sm"
                  onClick={handlePrintPermanentQrCard}
                  className="text-xs text-white bg-blue-600 hover:bg-blue-700"
                >
                  Print
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Settings Modal */}
        {showSettings && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={() => setShowSettings(false)}
          >
            <div
              className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden flex flex-col max-h-[88vh]"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center justify-between p-4 border-b border-border">
                <div className="flex items-center gap-2">
                  <Settings className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  <h2 className="text-base font-semibold">NEPrint Settings</h2>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowSettings(false)}
                  className="h-8 w-8"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>

              <div className="flex border-b border-border bg-muted/40 px-3 pt-2 gap-1 overflow-x-auto">
                {(
                  [
                    ['cloud', 'Shop & Cloud', Cloud],
                    ['network', 'Wi-Fi LAN', Network],
                    ['firewall', 'Firewall', ShieldCheck],
                    ['printers', 'Printers', Printer],
                  ] as const
                ).map(([tabKey, tabLabel, IconComp]) => (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => setSettingsTab(tabKey)}
                    className={`px-3 py-2 text-xs font-semibold rounded-t-lg transition-colors border-b-2 flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                      settingsTab === tabKey
                        ? 'border-blue-600 text-blue-600 dark:text-blue-400 bg-card'
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <IconComp className="w-3.5 h-3.5" />
                    {tabLabel}
                  </button>
                ))}
              </div>

              <div className="p-5 flex-1 overflow-y-auto flex flex-col gap-4 text-xs">
                {settingsTab === 'cloud' && (
                  <div className="flex flex-col gap-4">
                    <div className="p-3.5 bg-muted/50 border border-border rounded-xl flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-bold text-foreground block">
                          NEPrint Cloud Backend
                        </span>
                        <span className="text-[11px] text-muted-foreground truncate block">
                          Signed in as {authSession.user.email}
                        </span>
                      </div>
                      <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                        Active
                      </span>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between">
                        <label className="font-semibold">Permanent Shop ID</label>
                        {shopLocked && (
                          <span className="text-[11px] font-semibold text-amber-500 inline-flex items-center gap-1">
                            <Lock className="w-3 h-3" /> Locked
                          </span>
                        )}
                      </div>
                      <Input
                        value={shopId}
                        disabled={shopLocked}
                        onChange={e => {
                          if (shopLocked) return
                          const val = sanitizeShopId(e.target.value)
                          setShopId(val)
                          localStorage.setItem('nearby_shop_unique_id', val)
                        }}
                        className={`font-mono text-xs h-9 ${shopLocked ? 'opacity-70 cursor-not-allowed' : ''}`}
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label className="font-semibold">Shop Name</label>
                      <Input
                        value={shopName}
                        onChange={e => {
                          setShopName(e.target.value)
                          localStorage.setItem('nearby_shop_name', e.target.value)
                        }}
                        className="text-xs h-9"
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label className="font-semibold">Owner / Counter Name</label>
                      <Input
                        value={ownerName}
                        onChange={e => {
                          setOwnerName(e.target.value)
                          localStorage.setItem('nearby_owner_name', e.target.value)
                        }}
                        className="text-xs h-9"
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label className="font-semibold">Public Customer Portal URL</label>
                      <Input
                        value={publicAppUrl}
                        onChange={e => {
                          setPublicAppUrl(e.target.value)
                          localStorage.setItem('nearby_public_app_url', e.target.value)
                        }}
                        className="font-mono text-xs h-9"
                      />
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-border">
                      <Button
                        onClick={handleSaveShop}
                        disabled={isSavingShop}
                        className="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs h-9"
                      >
                        {isSavingShop ? 'Saving…' : 'Save & Sync Shop Profile'}
                      </Button>
                      <Button
                        variant="outline"
                        onClick={handleSignOut}
                        className="text-red-500 hover:text-red-600 hover:bg-red-500/10 border-red-500/20 text-xs gap-1.5 h-9"
                      >
                        <LogOut className="w-3.5 h-3.5" /> Sign Out
                      </Button>
                    </div>
                  </div>
                )}

                {settingsTab === 'network' && (
                  <div className="flex flex-col gap-4">
                    {!isTauri ? (
                      <div className="p-4 rounded-xl bg-muted/50 border border-border text-muted-foreground leading-relaxed">
                        Local Wi-Fi IPP broadcasting, adapter IP selection, and local LAN printer discovery require{' '}
                        <strong className="text-foreground">NEPrint Desktop</strong> installed on your shop computer.
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-col gap-1.5">
                          <label className="font-semibold">Broadcast Device Name</label>
                          <div className="flex items-center gap-2">
                            <Input
                              value={deviceName}
                              onChange={e => setDeviceName(e.target.value)}
                              placeholder="NEPrint Counter"
                              className="text-xs h-9 flex-1"
                            />
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={savePrinterName}
                              disabled={isSavingName}
                              className="h-9 text-xs"
                            >
                              {isSavingName ? 'Saving…' : 'Save'}
                            </Button>
                          </div>
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <label className="font-semibold">Wireless IPP Address</label>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs bg-muted border border-border px-2.5 py-2 rounded-lg truncate flex-1">
                              {wirelessIppUrl}
                            </span>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={handleCopyIpp}
                              className="h-9 px-3 text-xs gap-1.5 shrink-0"
                            >
                              {copiedIpp ? (
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{copiedIpp ? 'Copied' : 'Copy'}</span>
                            </Button>
                          </div>
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <label className="font-semibold">Local Wi-Fi Portal URL</label>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs bg-muted border border-border px-2.5 py-2 rounded-lg truncate flex-1">
                              {localPortalUrl}
                            </span>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={handleCopyLocalLink}
                              className="h-9 px-3 text-xs gap-1.5 shrink-0"
                            >
                              {copiedLocalLink ? (
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{copiedLocalLink ? 'Copied' : 'Copy'}</span>
                            </Button>
                          </div>
                        </div>

                        {localIps.length > 0 && (
                          <div className="flex flex-col gap-1.5">
                            <label className="font-semibold">Active Network Adapter IP</label>
                            <select
                              value={activeIp}
                              onChange={e => {
                                setSelectedIp(e.target.value)
                                localStorage.setItem('nearby_selected_ip', e.target.value)
                              }}
                              className="font-mono bg-background border border-border rounded-lg p-2 outline-none text-xs"
                            >
                              {localIps.map(ip => (
                                <option key={ip} value={ip}>
                                  {ip}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div className="p-3 bg-muted/40 border border-border rounded-xl flex items-center justify-between">
                          <div>
                            <span className="font-semibold block">
                              Local Wi-Fi IPP &amp; mDNS Broadcast
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                              {isBroadcasting
                                ? 'Broadcasting on local network (Port 8631)'
                                : 'Broadcast stopped'}
                            </span>
                            {broadcastError && (
                              <span className="text-[11px] text-red-500 block mt-0.5">
                                {broadcastError}
                              </span>
                            )}
                          </div>
                          <Switch checked={isBroadcasting} onCheckedChange={toggleBroadcast} />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="flex items-center justify-between p-2.5 rounded-xl bg-muted/40 border border-border">
                            <span className="text-xs font-semibold">Auto-Print: Wi-Fi Direct</span>
                            <Switch checked={autoPrintWifi} onCheckedChange={setAutoPrintWifi} />
                          </div>
                          <div className="flex items-center justify-between p-2.5 rounded-xl bg-muted/40 border border-border">
                            <span className="text-xs font-semibold">Auto-Print: Local Portal</span>
                            <Switch checked={autoPrintWeb} onCheckedChange={setAutoPrintWeb} />
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {settingsTab === 'firewall' && (
                  <div className="flex flex-col gap-3">
                    {!isTauri ? (
                      <div className="p-4 rounded-xl bg-muted/50 border border-border text-muted-foreground leading-relaxed">
                        Windows Firewall rules for Port 8631 are configured directly inside{' '}
                        <strong className="text-foreground">NEPrint Desktop</strong>.
                      </div>
                    ) : (
                      <>
                        <div className="p-3.5 bg-muted/40 border border-border rounded-xl flex items-center justify-between gap-3">
                          <div>
                            <span className="font-semibold block">
                              Windows Firewall Port 8631 ({firewallOk ? 'Allowed' : 'Check Needed'})
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                              Required for local Wi-Fi mobile and LAN printing
                            </span>
                          </div>
                          <Button
                            size="sm"
                            onClick={handleFixFirewall}
                            disabled={isFixingFirewall}
                            className="text-xs h-8"
                          >
                            {isFixingFirewall ? 'Applying…' : 'Allow Port 8631'}
                          </Button>
                        </div>
                        {firewallStatus && (
                          <div className="text-xs p-2.5 bg-muted rounded-lg font-mono">
                            {firewallStatus}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {settingsTab === 'printers' && (
                  <div className="flex flex-col gap-2">
                    {!isTauri ? (
                      <div className="p-4 rounded-xl bg-muted/50 border border-border text-muted-foreground leading-relaxed">
                        Local USB and network printer enumeration requires{' '}
                        <strong className="text-foreground">NEPrint Desktop</strong>.
                      </div>
                    ) : usablePrinters.length === 0 ? (
                      <div className="p-4 text-center text-muted-foreground">
                        No physical printers detected on this PC.
                      </div>
                    ) : (
                      usablePrinters.map(p => (
                        <div
                          key={p.name}
                          className="p-3 bg-muted/30 border border-border rounded-lg flex items-center justify-between"
                        >
                          <span className="font-medium">{p.name}</span>
                          <span
                            className={`text-xs font-semibold ${
                              p.online ? 'text-emerald-500' : 'text-muted-foreground'
                            }`}
                          >
                            {p.online ? 'Online' : 'Offline'}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Help & Support Modal */}
        {showHelpModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={() => setShowHelpModal(false)}
          >
            <div
              className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[88vh]"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center justify-between p-4 border-b border-border">
                <div className="flex items-center gap-2">
                  <HelpCircle className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  <h2 className="text-base font-semibold">NEPrint Help &amp; Support</h2>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowHelpModal(false)}
                  className="h-8 w-8"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>

              <div className="p-5 overflow-y-auto flex flex-col gap-4 text-xs">
                <div className="p-4 rounded-xl bg-blue-600/10 border border-blue-500/20 flex flex-col gap-1">
                  <span className="font-bold text-sm text-blue-600 dark:text-blue-400">
                    NEPrint — Next-Generation Cloud Printing Platform
                  </span>
                  <p className="text-muted-foreground leading-relaxed">
                    PRINT SMART. PRINT ANYWHERE. Built for commercial print shops, CSC centers, and multi-printer counters.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <a
                    href="mailto:imnootan@gmail.com"
                    className="p-3 rounded-xl bg-muted/40 border border-border hover:border-blue-500/50 transition-colors flex items-center gap-3"
                  >
                    <div className="p-2 rounded-lg bg-blue-600/15 text-blue-600 dark:text-blue-400">
                      <Mail className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="block font-semibold text-foreground">Email Support</span>
                      <span className="text-[11px] text-blue-600 dark:text-blue-400 font-mono truncate block">
                        imnootan@gmail.com
                      </span>
                    </div>
                  </a>

                  <div className="p-3 rounded-xl bg-muted/40 border border-border flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      <MessageSquare className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="block font-semibold text-foreground">Support Hours</span>
                      <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                        <Phone className="w-3 h-3" /> Mon–Sat · 10:00 AM – 7:00 PM
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <h3 className="font-bold text-foreground text-xs">Quick Troubleshooting</h3>
                  <div className="p-3.5 rounded-xl bg-muted/30 border border-border flex flex-col gap-2.5 leading-relaxed text-muted-foreground">
                    <div>
                      <strong className="text-foreground">1. NEPrint Web vs NEPrint Desktop:</strong>{' '}
                      Use NEPrint Web in any browser to manage your shop profile, QR codes, and cloud queue. Run NEPrint Desktop on your shop PC to connect directly to USB and LAN printers.
                    </div>
                    <div>
                      <strong className="text-foreground">2. Customer sees &ldquo;Counter Offline&rdquo;:</strong>{' '}
                      Keep NEPrint Desktop open on your counter PC. It sends a live heartbeat every 30 seconds.
                    </div>
                    <div>
                      <strong className="text-foreground">3. Printer routing:</strong>{' '}
                      In NEPrint Desktop, choose your physical B&amp;W LaserJet and Color InkTank printers under Dual Printer Assignment.
                    </div>
                    <div>
                      <strong className="text-foreground">4. Privacy &amp; cleanup:</strong>{' '}
                      Customer documents are automatically deleted from cloud storage immediately after confirmed printing or rejection.
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Printable Counter Standee Card (Visible only during Print / PDF Export) */}
      <div id="standee-print-area">
        <div
          style={{
            border: '3px solid #1d4ed8',
            borderRadius: '24px',
            padding: '38px 28px',
            maxWidth: '460px',
            width: '100%',
            margin: '0 auto',
            textAlign: 'center',
            background: '#ffffff',
            color: '#0f172a',
            fontFamily: '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif',
          }}
        >
          <div
            style={{
              fontSize: '11px',
              fontWeight: 800,
              color: '#1d4ed8',
              letterSpacing: '0.12em',
              marginBottom: '10px',
            }}
          >
            {printStandeeType === 'wifi'
              ? 'NEPRINT LOCAL WI-FI PRINT'
              : 'PRINT SMART. PRINT ANYWHERE.'}
          </div>

          <div
            style={{
              fontSize: '34px',
              fontWeight: 900,
              color: '#0b1220',
              margin: '0 0 4px',
              letterSpacing: '-0.5px',
            }}
          >
            NE<span style={{ color: '#2563eb' }}>Print</span>
          </div>

          <div
            style={{
              fontSize: '19px',
              fontWeight: 700,
              color: '#1e3a8a',
              marginBottom: '22px',
            }}
          >
            {shopName || 'NEPrint Counter'}
          </div>

          <div style={{ display: 'flex', justifyContent: 'center', margin: '20px 0' }}>
            <div
              style={{
                padding: '14px',
                background: '#ffffff',
                border: '2px solid #e2e8f0',
                borderRadius: '18px',
              }}
            >
              <QRCodeSVG
                value={printStandeeType === 'wifi' ? localPortalUrl : permanentCustomerUrl}
                size={220}
                level="M"
                includeMargin={false}
              />
            </div>
          </div>

          <div style={{ fontSize: '20px', fontWeight: 800, color: '#0f172a', margin: '14px 0 6px' }}>
            Scan to Upload &amp; Print Instantly
          </div>
          <div style={{ fontSize: '14px', color: '#475569', marginBottom: '18px', fontWeight: 600 }}>
            फ़ोन कैमरा से स्कैन करके सीधे प्रिंट भेजें — सुरक्षित, आसान और तेज़
          </div>

          <div
            style={{
              fontFamily: 'monospace',
              fontSize: '12px',
              color: '#1d4ed8',
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              padding: '8px 14px',
              borderRadius: '8px',
              display: 'inline-block',
              wordBreak: 'break-all',
              marginTop: '6px',
              fontWeight: 600,
            }}
          >
            {printStandeeType === 'wifi' ? localPortalUrl : permanentCustomerUrl}
          </div>

          <div style={{ marginTop: '22px', fontSize: '11px', color: '#64748b', fontWeight: 500 }}>
            Files are automatically deleted immediately after printing.
          </div>
        </div>
      </div>
    </>
  )
}
