import React, { useEffect, useMemo, useState } from 'react'
import {
  ShieldCheck, Store, Printer, Activity, Calendar, Lock, LogOut,
  RefreshCw, Search, AlertTriangle, BarChart3, CheckCircle2, CircleOff,
  ArrowLeft
} from 'lucide-react'
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, BarChart, Bar, Legend
} from 'recharts'
import { supabase, isShopLive, getAuthorizedSuperAdminEmail } from './supabaseClient'
import { navigateTo } from './lib/runtime'
import { BrandMark } from './components/BrandMark'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

type AdminShopRow = {
  id?: string
  shop_unique_id: string
  shop_name: string
  owner_name?: string
  last_active_at?: string | null
  created_at?: string
}

// Strict privacy guarantee: NEPrint Control NEVER queries file_url or customer_name
type AdminJobMeta = {
  id: string
  shop_unique_id: string
  status: string
  created_at?: string
}

export default function AdminPanel() {
  const authorizedAdminEmail = useMemo(() => getAuthorizedSuperAdminEmail(), [])

  const [authLoading, setAuthLoading] = useState(true)
  const [userEmail, setUserEmail] = useState<string | null>(null)
  const [emailInput, setEmailInput] = useState('')
  const [passwordInput, setPasswordInput] = useState('')
  const [authError, setAuthError] = useState('')
  const [isSigningIn, setIsSigningIn] = useState(false)

  const [shops, setShops] = useState<AdminShopRow[]>([])
  const [jobs, setJobs] = useState<AdminJobMeta[]>([])
  const [isLoadingData, setIsLoadingData] = useState(false)
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('')
  const [dataError, setDataError] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'offline'>('all')

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUserEmail(data.session?.user?.email?.toLowerCase() || null)
      setAuthLoading(false)
    })

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserEmail(session?.user?.email?.toLowerCase() || null)
      setAuthLoading(false)
    })

    return () => {
      sub.subscription.unsubscribe()
    }
  }, [])

  const isAuthorizedAdmin = Boolean(userEmail && userEmail === authorizedAdminEmail)

  const fetchAdminData = async () => {
    if (!isAuthorizedAdmin) return
    setIsLoadingData(true)
    setDataError('')
    try {
      const [shopsRes, jobsRes] = await Promise.all([
        supabase
          .from('shops')
          .select('id, shop_unique_id, shop_name, owner_name, last_active_at, created_at')
          .order('created_at', { ascending: false }),
        supabase
          .from('print_jobs')
          .select('id, shop_unique_id, status, created_at')
          .order('created_at', { ascending: false })
          .limit(5000),
      ])

      if (shopsRes.error) {
        // Fallback if last_active_at column hasn't been added yet
        const fallbackShops = await supabase
          .from('shops')
          .select('id, shop_unique_id, shop_name, owner_name, created_at')
          .order('created_at', { ascending: false })
        if (fallbackShops.error) throw fallbackShops.error
        setShops((fallbackShops.data || []) as AdminShopRow[])
      } else {
        setShops((shopsRes.data || []) as AdminShopRow[])
      }

      if (jobsRes.error) throw jobsRes.error
      setJobs((jobsRes.data || []) as AdminJobMeta[])
      setLastSyncedAt(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      )
    } catch (err: unknown) {
      console.error('NEPrint Control fetch error:', err)
      setDataError(err instanceof Error ? err.message : String(err))
    } finally {
      setIsLoadingData(false)
    }
  }

  useEffect(() => {
    if (isAuthorizedAdmin) {
      fetchAdminData()
      const interval = setInterval(fetchAdminData, 30_000)
      return () => clearInterval(interval)
    }
  }, [isAuthorizedAdmin])

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setAuthError('')
    setIsSigningIn(true)
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: emailInput.trim(),
        password: passwordInput,
      })
      if (error) throw error
      const signedEmail = data.user?.email?.toLowerCase() || ''
      if (signedEmail !== authorizedAdminEmail) {
        // Immediately revoke unauthorized session attempting Super Admin access
        await supabase.auth.signOut()
        setUserEmail(null)
        setAuthError(
          'Access denied. Only authorized NEPrint Control Super Admin accounts can sign in here.'
        )
      }
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed')
    } finally {
      setIsSigningIn(false)
    }
  }

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    setUserEmail(null)
    setShops([])
    setJobs([])
  }

  // Compute KPIs, 7-Day Daily Volume, and Shop-wise Usage (metadata & counts only)
  const metrics = useMemo(() => {
    const now = new Date()
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()

    const printedJobs = jobs.filter(j => j.status === 'printed')
    const todaysPrints = printedJobs.filter(
      j => j.created_at && new Date(j.created_at).getTime() >= startOfToday
    ).length
    const lifetimePrints = printedJobs.length
    const liveShopsCount = shops.filter(s => isShopLive(s.last_active_at)).length

    // Last 7 days daily volume
    const dailyMap = new Map<string, { date: string; prints: number; totalJobs: number }>()
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now)
      d.setDate(now.getDate() - i)
      const key = d.toISOString().slice(0, 10)
      const label = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
      dailyMap.set(key, { date: label, prints: 0, totalJobs: 0 })
    }

    for (const j of jobs) {
      if (!j.created_at) continue
      const key = new Date(j.created_at).toISOString().slice(0, 10)
      const bucket = dailyMap.get(key)
      if (bucket) {
        bucket.totalJobs += 1
        if (j.status === 'printed') {
          bucket.prints += 1
        }
      }
    }

    const dailyChartData = Array.from(dailyMap.values())

    // Shop-wise counts
    const shopCounts = new Map<string, { today: number; total: number }>()
    for (const j of printedJobs) {
      const sid = (j.shop_unique_id || '').toLowerCase()
      if (!sid) continue
      const cur = shopCounts.get(sid) || { today: 0, total: 0 }
      cur.total += 1
      if (j.created_at && new Date(j.created_at).getTime() >= startOfToday) {
        cur.today += 1
      }
      shopCounts.set(sid, cur)
    }

    const shopRows = shops.map(s => {
      const sid = (s.shop_unique_id || '').toLowerCase()
      const counts = shopCounts.get(sid) || { today: 0, total: 0 }
      return {
        ...s,
        live: isShopLive(s.last_active_at),
        todayPrints: counts.today,
        totalPrints: counts.total,
      }
    })

    const topShopsChartData = [...shopRows]
      .sort((a, b) => b.totalPrints - a.totalPrints)
      .slice(0, 7)
      .map(s => ({
        name: s.shop_name?.slice(0, 14) || s.shop_unique_id,
        Today: s.todayPrints,
        Total: s.totalPrints,
      }))

    return {
      totalShops: shops.length,
      liveShopsCount,
      todaysPrints,
      lifetimePrints,
      dailyChartData,
      topShopsChartData,
      shopRows,
    }
  }, [shops, jobs])

  const filteredShops = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return metrics.shopRows.filter(s => {
      if (statusFilter === 'online' && !s.live) return false
      if (statusFilter === 'offline' && s.live) return false
      if (!q) return true
      return (
        s.shop_name?.toLowerCase().includes(q) ||
        s.shop_unique_id?.toLowerCase().includes(q) ||
        s.owner_name?.toLowerCase().includes(q)
      )
    })
  }, [metrics.shopRows, searchQuery, statusFilter])

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#0b1220] flex flex-col items-center justify-center gap-5">
        <div className="w-[80px] h-[80px] rounded-[20px] bg-white flex items-center justify-center shadow-xl">
          <div className="loader"></div>
        </div>
        <span className="text-xs font-semibold text-slate-400 tracking-wide">
          Verifying NEPrint Control session…
        </span>
      </div>
    )
  }

  if (!userEmail) {
    return (
      <div className="min-h-screen bg-[#0b1220] text-slate-100 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-sm bg-[#111c33] border border-slate-800 rounded-2xl p-6 shadow-2xl flex flex-col gap-5">
          <div className="flex items-center justify-between">
            <BrandMark product="Control" size="md" showTagline inverted />
            <div className="p-2 rounded-lg bg-blue-600/15 text-blue-400 border border-blue-500/25">
              <ShieldCheck className="w-5 h-5" />
            </div>
          </div>

          <div className="border-t border-slate-800 pt-4">
            <h1 className="text-base font-bold text-white">Super Admin Sign In</h1>
            <p className="text-xs text-slate-400 mt-1">
              Privacy-first analytics console. Shop counts and status metadata only — zero document access.
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs font-medium flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
              <span>{authError}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="admin-email" className="text-xs font-semibold text-slate-300">
                Super Admin Email
              </label>
              <Input
                id="admin-email"
                type="email"
                required
                autoComplete="username"
                value={emailInput}
                onChange={e => setEmailInput(e.target.value)}
                placeholder="admin@neprint.app"
                className="bg-[#0b1220] border-slate-800 text-sm h-10 text-white placeholder:text-slate-500"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="admin-password" className="text-xs font-semibold text-slate-300">
                Password
              </label>
              <Input
                id="admin-password"
                type="password"
                required
                autoComplete="current-password"
                value={passwordInput}
                onChange={e => setPasswordInput(e.target.value)}
                placeholder="Enter your password"
                className="bg-[#0b1220] border-slate-800 text-sm h-10 text-white placeholder:text-slate-500"
              />
            </div>

            <Button
              type="submit"
              disabled={isSigningIn}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs h-10 mt-1"
            >
              {isSigningIn ? 'Signing In…' : 'Sign In to NEPrint Control'}
            </Button>
          </form>

          <div className="flex items-center justify-between pt-3 border-t border-slate-800 text-xs text-slate-400">
            <button
              type="button"
              onClick={() => navigateTo('/shop-panel')}
              className="hover:text-white transition-colors inline-flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Shop Dashboard
            </button>
            <button
              type="button"
              onClick={() => navigateTo('/')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              NEPrint Upload
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (!isAuthorizedAdmin) {
    return (
      <div className="min-h-screen bg-[#0b1220] text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-sm w-full bg-[#111c33] border border-red-500/30 rounded-2xl p-6 text-center flex flex-col items-center gap-4 shadow-xl">
          <div className="p-3 rounded-xl bg-red-500/15 text-red-400 border border-red-500/25">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-bold text-red-400">Restricted Access</h2>
            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
              Signed in as <span className="font-mono text-slate-200">{userEmail}</span>. Standard shop accounts cannot access NEPrint Control.
            </p>
          </div>
          <div className="flex items-center gap-2 w-full">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigateTo('/shop-panel')}
              className="flex-1 text-xs border-slate-700 text-slate-200 hover:bg-slate-800"
            >
              Go to NEPrint Web
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleSignOut}
              className="gap-1.5 text-xs border-red-500/30 text-red-300 hover:bg-red-500/10"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#0b1220] text-slate-100 flex flex-col">
      {/* Top Bar Contract: Brand — Nav Links — Primary Actions */}
      <header className="sticky top-0 z-30 bg-[#111c33]/95 backdrop-blur-md border-b border-slate-800 px-4 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-6">
          <BrandMark product="Control" size="sm" inverted />

          <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-400">
            <button
              type="button"
              onClick={() => navigateTo('/')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              NEPrint Upload
            </button>
            <button
              type="button"
              onClick={() => navigateTo('/shop-panel')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              NEPrint Web
            </button>
            <span className="text-white font-semibold whitespace-nowrap shrink-0">
              Super Admin
            </span>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={fetchAdminData}
              disabled={isLoadingData}
              className="gap-1.5 text-xs h-9 bg-[#0b1220] border-slate-700 text-slate-200 hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingData ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleSignOut}
              className="gap-1.5 text-xs h-9 text-slate-400 hover:text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 flex flex-col gap-6">
        {/* Console Subtitle & Privacy Boundary Notice */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">
              Platform Operations Overview
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Aggregate print counts and shop metadata only · Zero customer document access
              {lastSyncedAt ? ` · Last synced ${lastSyncedAt}` : ''}
            </p>
          </div>
          <div className="text-xs text-slate-400 flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span>Authorized Admin:</span>
            <span className="font-mono text-slate-200">{userEmail}</span>
          </div>
        </div>

        {dataError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs flex items-center gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
            <span>Unable to load latest telemetry: {dataError}</span>
          </div>
        )}

        {/* Top KPI Metrics Grid */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#111c33] border border-slate-800 rounded-xl p-5 flex items-center justify-between">
            <div>
              <span className="text-xs font-medium text-slate-400">Total Registered Shops</span>
              <div className="text-3xl font-extrabold text-white mt-1.5 tabular-nums">
                {metrics.totalShops.toLocaleString()}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-blue-500/15 text-blue-400">
              <Store className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-[#111c33] border border-slate-800 rounded-xl p-5 flex items-center justify-between">
            <div>
              <span className="text-xs font-medium text-slate-400">Live Active Shops</span>
              <div className="text-3xl font-extrabold text-emerald-400 mt-1.5 tabular-nums">
                {metrics.liveShopsCount.toLocaleString()}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-500/15 text-emerald-400">
              <Activity className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-[#111c33] border border-slate-800 rounded-xl p-5 flex items-center justify-between">
            <div>
              <span className="text-xs font-medium text-slate-400">Today&apos;s Prints</span>
              <div className="text-3xl font-extrabold text-sky-400 mt-1.5 tabular-nums">
                {metrics.todaysPrints.toLocaleString()}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-sky-500/15 text-sky-400">
              <Calendar className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-[#111c33] border border-slate-800 rounded-xl p-5 flex items-center justify-between">
            <div>
              <span className="text-xs font-medium text-slate-400">Lifetime Total Prints</span>
              <div className="text-3xl font-extrabold text-indigo-300 mt-1.5 tabular-nums">
                {metrics.lifetimePrints.toLocaleString()}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-indigo-500/15 text-indigo-300">
              <Printer className="w-5 h-5" />
            </div>
          </div>
        </section>

        {/* Analytics Charts */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Chart 1: Last 7 Days Daily Volume */}
          <div className="bg-[#111c33] border border-slate-800 rounded-xl p-5 flex flex-col gap-4">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-blue-400" />
                Daily Print Volume (Last 7 Days)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Completed print jobs compared against total daily submissions
              </p>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={metrics.dailyChartData} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="neprintPrints" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563eb" stopOpacity={0.45} />
                      <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="date" stroke="#64748b" fontSize={11} />
                  <YAxis stroke="#64748b" fontSize={11} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0b1220',
                      borderColor: '#1e293b',
                      borderRadius: '10px',
                      fontSize: '12px',
                      color: '#f8fafc',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="totalJobs"
                    name="Submitted"
                    stroke="#64748b"
                    strokeWidth={1.5}
                    strokeDasharray="4 4"
                    fill="none"
                  />
                  <Area
                    type="monotone"
                    dataKey="prints"
                    name="Printed"
                    stroke="#3b82f6"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#neprintPrints)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 2: Shop-wise Usage */}
          <div className="bg-[#111c33] border border-slate-800 rounded-xl p-5 flex flex-col gap-4">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Store className="w-4 h-4 text-emerald-400" />
                Shop-Wise Usage (Top Shops)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Today&apos;s prints versus lifetime completed prints per counter
              </p>
            </div>
            <div className="h-64 w-full">
              {metrics.topShopsChartData.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  No shop activity recorded yet.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.topShopsChartData} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="name" stroke="#64748b" fontSize={11} />
                    <YAxis stroke="#64748b" fontSize={11} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0b1220',
                        borderColor: '#1e293b',
                        borderRadius: '10px',
                        fontSize: '12px',
                        color: '#f8fafc',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar dataKey="Today" fill="#38bdf8" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Total" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </section>

        {/* Registered Shops Directory */}
        <section className="bg-[#111c33] border border-slate-800 rounded-xl p-5 flex flex-col gap-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-white">Registered Shops Directory</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Real-time online status based on 90-second NEPrint Desktop heartbeat
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              {/* Status Filter Segmented Buttons */}
              <div className="flex items-center gap-1 p-1 bg-[#0b1220] border border-slate-800 rounded-lg text-xs">
                {(['all', 'online', 'offline'] as const).map(tab => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setStatusFilter(tab)}
                    className={`px-3 py-1.5 rounded-md font-medium capitalize transition-colors whitespace-nowrap cursor-pointer ${
                      statusFilter === tab
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>

              {/* Search Input */}
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search shop, owner, or ID..."
                  className="pl-8 bg-[#0b1220] border-slate-800 text-xs h-9 text-white placeholder:text-slate-500"
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto -mx-5 px-5">
            <table className="w-full text-left border-collapse text-xs min-w-[600px]">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-semibold">
                  <th className="py-3 px-3">Shop &amp; Owner</th>
                  <th className="py-3 px-3">Unique Shop ID</th>
                  <th className="py-3 px-3">Counter Status</th>
                  <th className="py-3 px-3 text-right">Today&apos;s Prints</th>
                  <th className="py-3 px-3 text-right">Lifetime Prints</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {isLoadingData && shops.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-400">
                      Loading registered shops…
                    </td>
                  </tr>
                ) : filteredShops.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      No shops match your current filter.
                    </td>
                  </tr>
                ) : (
                  filteredShops.map(shop => (
                    <tr key={shop.shop_unique_id} className="hover:bg-[#0b1220]/60 transition-colors">
                      <td className="py-3.5 px-3">
                        <div className="font-semibold text-slate-100">
                          {shop.shop_name || 'Unnamed Shop'}
                        </div>
                        {shop.owner_name && (
                          <div className="text-[11px] text-slate-400 mt-0.5">{shop.owner_name}</div>
                        )}
                      </td>
                      <td className="py-3.5 px-3 font-mono text-blue-400">
                        {shop.shop_unique_id}
                      </td>
                      <td className="py-3.5 px-3">
                        {shop.live ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-400 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Online</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-slate-400 font-medium">
                            <CircleOff className="w-3.5 h-3.5 shrink-0" />
                            <span>Offline</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono font-semibold text-sky-400 tabular-nums">
                        {shop.todayPrints.toLocaleString()}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono font-semibold text-white tabular-nums">
                        {shop.totalPrints.toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  )
}
