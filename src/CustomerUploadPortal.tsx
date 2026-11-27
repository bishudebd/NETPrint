import React, { useState, useEffect, useRef, useCallback } from 'react'
import {
  Upload, FileText, CreditCard, Crop, RotateCw, RefreshCw, Check,
  X, ShieldCheck, AlertTriangle, Lock, Globe, Store, Send, Sliders,
  Camera, CheckCircle2, CircleOff, LogIn, Plus, Minus
} from 'lucide-react'
import { supabase, ShopRecord, isShopLive } from './supabaseClient'
import { Point2D, detectCardCorners, warpPerspectiveTransform, lazyLoadOpenCV } from './lib/cardDetector'
import { validateUploadFile, sanitizeFileName, sanitizeShopId } from './lib/security'
import { navigateTo } from './lib/runtime'
import { BrandMark } from './components/BrandMark'

// -------------------------------------------------------------
// Bilingual Localization (Professional English & Pure Hindi)
// -------------------------------------------------------------
const I18N = {
  en: {
    portalTitle: 'NEPrint Upload',
    tagline: 'PRINT SMART. PRINT ANYWHERE.',
    langLabel: 'हिन्दी',
    cloudOnline: 'Counter Online',
    cloudOffline: 'Counter Offline',
    shopLogin: 'Shop Login',
    changeShop: 'Switch Shop',
    shopIdPlaceholder: 'Enter Shop ID (e.g. my_shop)',
    connectShop: 'Connect',
    customerNameLabel: 'Customer Name',
    customerNameHint: '(Auto-filled, tap to edit)',
    randomizeName: 'New Guest ID',
    customerPlaceholder: 'e.g. Rahul Sharma',
    tabCard: 'Aadhaar / PAN (CR80)',
    tabDoc: 'Document / Photos',
    cardLayoutLabel: 'Card Print Layout',
    layoutBoth: 'Front & Back',
    layoutFront: 'Front Only',
    layoutBack: 'Back Only',
    placementLabel: 'Page Placement',
    placeTop: 'Upper Half (Standard)',
    placeCenter: 'Center of Page',
    docSidesLabel: 'Print Sides',
    sideSingle: 'Single-Sided (1-Side)',
    sideDouble: 'Double-Sided (Duplex)',
    paperSizeLabel: 'Paper Size',
    orientationLabel: 'Orientation',
    portrait: 'Portrait',
    landscape: 'Landscape',
    frontTitle: 'Front Side',
    frontHint: 'Tap to capture or upload',
    backTitle: 'Back Side',
    backHint: 'Tap to capture or upload',
    cropBtn: 'Crop',
    a4PreviewTitle: 'A4 Sheet Preview',
    a4PreviewSub: 'Standard CR80 Layout',
    a4LayoutDesc: 'Front and back cards are automatically aligned to ISO CR80 dimensions on the sheet.',
    uploadDocTitle: 'Upload Document or Photo',
    uploadDocSub: 'PDF, JPG, PNG, WEBP · Max 25 MB',
    filterLabel: 'Document Enhancement Filter',
    filterSub: 'Adaptive Scan Engine',
    filterBwTitle: 'Crisp B&W',
    filterBwSub: 'Shadow-free',
    filterColorTitle: 'Magic Color',
    filterColorSub: 'Clean paper',
    filterOrigTitle: 'Original',
    filterOrigSub: 'As captured',
    copiesLabel: 'Copies',
    colorModeLabel: 'Print Color',
    btnBw: 'B&W',
    btnColor: 'Color',
    submitBtn: 'Send to NEPrint Counter',
    submitting: 'Preparing Job…',
    uploadingFile: 'Uploading Document…',
    privacyFooter: 'Files are protected and automatically deleted from cloud storage immediately after printing.',
    successTitle: 'Print Job Sent Successfully',
    successSub: 'Your document is now in the shop counter queue for immediate printing.',
    resCustomerLabel: 'Customer',
    resDetailsLabel: 'Print Settings',
    resStatusLabel: 'Status',
    resStatusVal: 'Queued at Shop Counter',
    resShopLabel: 'Print Shop',
    printAnotherBtn: 'Print Another Document',
    cropHeader: 'Corner Crop & Straighten',
    cropAutoBtn: 'Auto Detect',
    cropResetBtn: 'Reset',
    cropApplyBtn: 'Crop & Apply',
    btnChange: 'Change',
    frontCardPlaceholder: 'Front (Top)',
    backCardPlaceholder: 'Back (Bottom)',
    alertEnterName: 'Please enter your name before submitting.',
    alertUploadCard: 'Please upload at least one side of your ID card.',
    alertSelectDoc: 'Please select a PDF or image file to print.',
    alertUploadFail: 'Upload failed. Please verify your connection and try again.',
    offlineHeading: 'Shop Counter Currently Offline',
    offlineBody: 'This print counter is not currently accepting cloud jobs. Please ask the shopkeeper to open NEPrint Desktop on their counter PC.',
    offlineRetry: 'Check Counter Status',
    rateLimitMsg: 'Queue limit reached: you already have 3 pending print jobs at this counter. Please wait for the shopkeeper to print or clear them.',
  },
  hi: {
    portalTitle: 'NEPrint अपलोड',
    tagline: 'PRINT SMART. PRINT ANYWHERE.',
    langLabel: 'English',
    cloudOnline: 'काउंटर ऑनलाइन',
    cloudOffline: 'काउंटर ऑफ़लाइन',
    shopLogin: 'शॉप लॉगिन',
    changeShop: 'दुकान बदलें',
    shopIdPlaceholder: 'शॉप ID दर्ज करें (जैसे: my_shop)',
    connectShop: 'जोड़ें',
    customerNameLabel: 'ग्राहक का नाम',
    customerNameHint: '(स्वतः भरा गया, बदलने के लिए टैप करें)',
    randomizeName: 'नया नाम',
    customerPlaceholder: 'जैसे: राहुल शर्मा',
    tabCard: 'आधार / पैन कार्ड (CR80)',
    tabDoc: 'दस्तावेज़ / फ़ोटो',
    cardLayoutLabel: 'कार्ड प्रिंट लेआउट',
    layoutBoth: 'सामने और पीछे',
    layoutFront: 'केवल सामने',
    layoutBack: 'केवल पीछे',
    placementLabel: 'कागज़ पर स्थिति',
    placeTop: 'ऊपरी आधा भाग (मानक)',
    placeCenter: 'कागज़ के बीच में',
    docSidesLabel: 'प्रिंट की सतह',
    sideSingle: 'एक तरफ (Single)',
    sideDouble: 'दोनों तरफ (Duplex)',
    paperSizeLabel: 'कागज़ का साइज़',
    orientationLabel: 'दिशा (Orientation)',
    portrait: 'लंबवत (Portrait)',
    landscape: 'क्षैतिज (Landscape)',
    frontTitle: 'सामने का भाग (Front)',
    frontHint: 'फ़ोटो अपलोड करें',
    backTitle: 'पीछे का भाग (Back)',
    backHint: 'फ़ोटो अपलोड करें',
    cropBtn: 'क्रॉप',
    a4PreviewTitle: 'A4 शीट प्रीव्यू',
    a4PreviewSub: 'मानक CR80 लेआउट',
    a4LayoutDesc: 'सामने और पीछे के दोनों भाग A4 शीट पर स्वचालित रूप से मानक आकार में व्यवस्थित हैं।',
    uploadDocTitle: 'दस्तावेज़ या फ़ोटो अपलोड करें',
    uploadDocSub: 'PDF, JPG, PNG, WEBP · अधिकतम 25 MB',
    filterLabel: 'दस्तावेज़ सुधार फ़िल्टर',
    filterSub: 'एडैप्टिव स्कैन इंजन',
    filterBwTitle: 'स्पष्ट B&W',
    filterBwSub: 'छाया रहित',
    filterColorTitle: 'मैजिक कलर',
    filterColorSub: 'साफ़ कागज़',
    filterOrigTitle: 'मूल प्रति',
    filterOrigSub: 'जैसा खींचा गया',
    copiesLabel: 'प्रतियों की संख्या',
    colorModeLabel: 'प्रिंट का प्रकार',
    btnBw: 'ब्लैक & व्हाइट',
    btnColor: 'रंगीन (Color)',
    submitBtn: 'NEPrint काउंटर को भेजें',
    submitting: 'तैयार किया जा रहा है…',
    uploadingFile: 'क्लाउड पर अपलोड हो रहा है…',
    privacyFooter: 'प्रिंट होते ही आपकी फ़ाइल क्लाउड स्टोरेज से स्वतः हमेशा के लिए हटा दी जाती है।',
    successTitle: 'प्रिंट सफलतापूर्वक भेजा गया',
    successSub: 'आपका दस्तावेज़ सीधे काउंटर प्रिंट कतार में भेज दिया गया है।',
    resCustomerLabel: 'ग्राहक',
    resDetailsLabel: 'प्रिंट विवरण',
    resStatusLabel: 'स्थिति',
    resStatusVal: 'काउंटर प्रिंट की प्रतीक्षा में',
    resShopLabel: 'दुकान',
    printAnotherBtn: 'दूसरा दस्तावेज़ प्रिंट करें',
    cropHeader: 'कॉर्नर क्रॉप और सीधा करें',
    cropAutoBtn: 'स्वतः पहचान',
    cropResetBtn: 'रीसेट',
    cropApplyBtn: 'क्रॉप लागू करें',
    btnChange: 'बदलें',
    frontCardPlaceholder: 'सामने (ऊपर)',
    backCardPlaceholder: 'पीछे (नीचे)',
    alertEnterName: 'कृपया अपना नाम दर्ज करें।',
    alertUploadCard: 'कृपया आधार या पैन कार्ड का कम से कम एक भाग अपलोड करें।',
    alertSelectDoc: 'कृपया प्रिंट करने के लिए कोई दस्तावेज़ या फ़ोटो चुनें।',
    alertUploadFail: 'प्रिंट अपलोड विफल रहा। कृपया पुनः प्रयास करें।',
    offlineHeading: 'दुकान काउंटर अभी ऑफ़लाइन है',
    offlineBody: 'यह काउंटर अभी ऑफ़लाइन है। कृपया दुकानदार से अपने कंप्यूटर पर NEPrint Desktop चालू करने के लिए कहें।',
    offlineRetry: 'स्थिति पुनः जांचें',
    rateLimitMsg: 'अधिकतम सीमा: इस काउंटर पर आपके 3 प्रिंट पहले से प्रतीक्षा में हैं। कृपया पहले उन्हें प्रिंट होने दें।',
  },
}

// -------------------------------------------------------------
// Local Adaptive Threshold & Shadow Removal Filter
// -------------------------------------------------------------
function applyAdobeScanFilter(canvas: HTMLCanvasElement, filterType: 'bw' | 'color' | 'original') {
  if (filterType === 'original') return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const w = canvas.width
  const h = canvas.height
  const imgData = ctx.getImageData(0, 0, w, h)
  const data = imgData.data

  const len = w * h
  const gray = new Uint8Array(len)
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    gray[j] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])
  }

  // Summed Area Table (Integral Image) for O(1) local mean
  const rowW = w + 1
  const integral = new Float64Array(rowW * (h + 1))
  for (let y = 0; y < h; y++) {
    let rowSum = 0
    const yRow = (y + 1) * rowW
    const prevYRow = y * rowW
    const gRow = y * w
    for (let x = 0; x < w; x++) {
      rowSum += gray[gRow + x]
      integral[yRow + x + 1] = integral[prevYRow + x + 1] + rowSum
    }
  }

  const radius = Math.max(14, Math.min(36, Math.round(Math.min(w, h) / 32)))

  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius)
    const y1 = Math.min(h, y + radius + 1)
    const gRow = y * w
    const dRow = gRow * 4

    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius)
      const x1 = Math.min(w, x + radius + 1)
      const count = (x1 - x0) * (y1 - y0)
      const sum =
        integral[y1 * rowW + x1] -
        integral[y0 * rowW + x1] -
        integral[y1 * rowW + x0] +
        integral[y0 * rowW + x0]
      const localMean = sum / count

      const idx = dRow + x * 4
      const g = gray[gRow + x]
      const ratio = g / (localMean + 1e-4)

      if (filterType === 'bw') {
        let val: number
        if (ratio >= 0.88) {
          val = 255
        } else if (ratio <= 0.65) {
          val = Math.max(0, Math.round((ratio / 0.65) * 45))
        } else {
          val = Math.round(45 + ((ratio - 0.65) / 0.23) * 210)
        }
        data[idx] = val
        data[idx + 1] = val
        data[idx + 2] = val
      } else if (filterType === 'color') {
        const factor =
          ratio >= 0.88
            ? 255 / Math.max(1, g)
            : Math.min(1.4, 1.0 / Math.max(0.45, ratio))
        data[idx] = Math.min(255, Math.round(data[idx] * factor))
        data[idx + 1] = Math.min(255, Math.round(data[idx + 1] * factor))
        data[idx + 2] = Math.min(255, Math.round(data[idx + 2] * factor))
      }
    }
  }

  ctx.putImageData(imgData, 0, 0)
}

const warpPerspective = warpPerspectiveTransform

function resolveInitialShopId(): string {
  let resolved = ''
  try {
    const search = new URLSearchParams(window.location.search)
    resolved = search.get('shop') || ''
    if (!resolved && window.location.hash.includes('?')) {
      const hashQuery = window.location.hash.split('?')[1]
      const hashParams = new URLSearchParams(hashQuery)
      resolved = hashParams.get('shop') || ''
    }
    if (!resolved && window.location.pathname.startsWith('/shop/')) {
      resolved = window.location.pathname.replace('/shop/', '').split('/')[0]
    }
  } catch {
    resolved = ''
  }

  const sanitized = sanitizeShopId(resolved)
  if (sanitized) return sanitized

  const lastVisited = sanitizeShopId(localStorage.getItem('nearby_last_visited_shop') || '')
  return lastVisited || 'nootan_prints'
}

export default function CustomerUploadPortal() {
  // Localization
  const [lang, setLang] = useState<'en' | 'hi'>(() => {
    try {
      const saved = localStorage.getItem('nearby_portal_lang')
      if (saved === 'en' || saved === 'hi') return saved
      return typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('hi')
        ? 'hi'
        : 'en'
    } catch {
      return 'en'
    }
  })
  const t = I18N[lang]

  const toggleLanguage = () => {
    const next = lang === 'en' ? 'hi' : 'en'
    setLang(next)
    try {
      localStorage.setItem('nearby_portal_lang', next)
    } catch {}
  }

  // Shop Context
  const [shopId, setShopId] = useState<string>(() => resolveInitialShopId())
  const [shopDetails, setShopDetails] = useState<ShopRecord | null>(null)
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true)
  const [isCheckingStatus, setIsCheckingStatus] = useState<boolean>(false)
  const [isShopOnline, setIsShopOnline] = useState<boolean>(true)
  const [showShopSwitcher, setShowShopSwitcher] = useState<boolean>(false)
  const [shopInput, setShopInput] = useState<string>('')
  const [inlineError, setInlineError] = useState<string>('')

  const [clientSessionId] = useState<string>(() => {
    try {
      const existing = localStorage.getItem('nearby_client_session_id')
      if (existing) return existing
      const generated = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
      localStorage.setItem('nearby_client_session_id', generated)
      return generated
    } catch {
      return `sess_${Date.now()}`
    }
  })

  const fetchShopStatus = useCallback(
    async (targetShopId: string, isFirst = false) => {
      const startTime = Date.now()
      if (!isFirst) setIsCheckingStatus(true)
      try {
        const { data } = await supabase
          .from('shops')
          .select('*')
          .eq('shop_unique_id', targetShopId)
          .maybeSingle()

        if (data) {
          setShopDetails(data as ShopRecord)
          setIsShopOnline(isShopLive((data as ShopRecord).last_active_at))
        } else {
          setShopDetails({
            shop_unique_id: targetShopId,
            shop_name: targetShopId.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
            owner_name: 'Print Counter',
          })
          setIsShopOnline(false)
        }
      } catch {
        // Keep last known state on transient network glitch
      } finally {
        setIsCheckingStatus(false)
        if (isFirst) {
          const elapsed = Date.now() - startTime
          const remaining = Math.max(0, 400 - elapsed)
          setTimeout(() => setIsInitialLoading(false), remaining)
        }
      }
    },
    []
  )

  useEffect(() => {
    try {
      localStorage.setItem('nearby_last_visited_shop', shopId)
    } catch {}
    fetchShopStatus(shopId, true)
    const heartbeatCheck = setInterval(() => fetchShopStatus(shopId, false), 20_000)
    return () => clearInterval(heartbeatCheck)
  }, [shopId, fetchShopStatus])

  const handleSwitchShop = (e: React.FormEvent) => {
    e.preventDefault()
    const clean = sanitizeShopId(shopInput)
    if (!clean) {
      setInlineError('Please enter a valid Shop ID (letters, numbers, underscores).')
      return
    }
    setInlineError('')
    setShopId(clean)
    setShowShopSwitcher(false)
    setShopInput('')
    try {
      window.history.replaceState({}, '', `/upload?shop=${encodeURIComponent(clean)}`)
    } catch {}
  }

  // Form State
  const [customerName, setCustomerName] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('nearby_customer_name')
      if (saved && saved.trim()) return saved
      return `Customer #${Math.floor(1000 + Math.random() * 9000)}`
    } catch {
      return `Customer #${Math.floor(1000 + Math.random() * 9000)}`
    }
  })
  const [mode, setMode] = useState<'card' | 'doc'>('doc')
  const [cardLayout, setCardLayout] = useState<'both' | 'front_only' | 'back_only'>('both')
  const [placement, setPlacement] = useState<'top' | 'center'>('top')
  const [paperSize, setPaperSize] = useState<'A4' | 'Legal' | '4x6'>('A4')
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait')
  const [docSides, setDocSides] = useState<'single' | 'double'>('single')
  const [copies, setCopies] = useState<number>(1)
  const [colorMode, setColorMode] = useState<'bw' | 'color'>('bw')
  const [docFilter, setDocFilter] = useState<'bw' | 'color' | 'original'>('bw')

  // Document mode state
  const [selectedDocFile, setSelectedDocFile] = useState<File | null>(null)
  const [docImageObj, setDocImageObj] = useState<HTMLImageElement | null>(null)
  const [docPreviewUrl, setDocPreviewUrl] = useState<string>('')

  // Card images state
  const [frontOriginal, setFrontOriginal] = useState<HTMLCanvasElement | HTMLImageElement | null>(null)
  const [frontProcessed, setFrontProcessed] = useState<HTMLImageElement | null>(null)
  const [frontRotation, setFrontRotation] = useState<number>(0)

  const [backOriginal, setBackOriginal] = useState<HTMLCanvasElement | HTMLImageElement | null>(null)
  const [backProcessed, setBackProcessed] = useState<HTMLImageElement | null>(null)
  const [backRotation, setBackRotation] = useState<number>(0)

  // Submitting & Success
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitProgress, setSubmitProgress] = useState(0)
  const [successJob, setSuccessJob] = useState<{
    customer: string
    details: string
    shop: string
    fileName: string
  } | null>(null)

  const a4CanvasRef = useRef<HTMLCanvasElement>(null)
  const frontInputRef = useRef<HTMLInputElement>(null)
  const backInputRef = useRef<HTMLInputElement>(null)
  const docInputRef = useRef<HTMLInputElement>(null)

  // -------------------------------------------------------------
  // Process Card Image Helper
  // -------------------------------------------------------------
  const processCard = useCallback(
    (
      orig: HTMLCanvasElement | HTMLImageElement | null,
      rotation: number,
      filter: 'bw' | 'color' | 'original',
      onDone: (img: HTMLImageElement) => void
    ) => {
      if (!orig) return
      const canvas = document.createElement('canvas')
      const is90 = rotation === 90 || rotation === 270
      const w = 'width' in orig ? orig.width : (orig as HTMLImageElement).naturalWidth
      const h = 'height' in orig ? orig.height : (orig as HTMLImageElement).naturalHeight

      canvas.width = is90 ? h : w
      canvas.height = is90 ? w : h
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.rotate((rotation * Math.PI) / 180)
      ctx.drawImage(orig, -w / 2, -h / 2)

      applyAdobeScanFilter(canvas, filter)

      const resImg = new Image()
      resImg.onload = () => onDone(resImg)
      resImg.src = canvas.toDataURL('image/jpeg', 0.95)
    },
    []
  )

  useEffect(() => {
    if (frontOriginal) {
      processCard(frontOriginal, frontRotation, docFilter, setFrontProcessed)
    }
  }, [frontOriginal, frontRotation, docFilter, processCard])

  useEffect(() => {
    if (backOriginal) {
      processCard(backOriginal, backRotation, docFilter, setBackProcessed)
    }
  }, [backOriginal, backRotation, docFilter, processCard])

  const drawRoundRect = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    fill: boolean,
    stroke: boolean
  ) => {
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.lineTo(x + w - r, y)
    ctx.quadraticCurveTo(x + w, y, x + w, y + r)
    ctx.lineTo(x + w, y + h - r)
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
    ctx.lineTo(x + r, y + h)
    ctx.quadraticCurveTo(x, y + h, x, y + h - r)
    ctx.lineTo(x, y + r)
    ctx.quadraticCurveTo(x, y, x + r, y)
    ctx.closePath()
    if (fill) ctx.fill()
    if (stroke) ctx.stroke()
  }

  const drawCardSlot = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      img: HTMLImageElement | null,
      x: number,
      y: number,
      w: number,
      h: number,
      label: string
    ) => {
      ctx.save()
      if (!img) {
        ctx.strokeStyle = '#cbd5e1'
        ctx.lineWidth = 1.2
        ctx.fillStyle = '#f8fafc'
        drawRoundRect(ctx, x, y, w, h, 6, true, true)
        ctx.fillStyle = '#94a3b8'
        ctx.font = '11px sans-serif'
        ctx.textAlign = 'center'
        ctx.fillText(label, x + w / 2, y + h / 2 + 4)
      } else {
        drawRoundRect(ctx, x, y, w, h, 6, false, false)
        ctx.clip()
        ctx.drawImage(img, x, y, w, h)
        ctx.restore()

        ctx.save()
        ctx.strokeStyle = '#cbd5e1'
        ctx.lineWidth = 0.8
        drawRoundRect(ctx, x, y, w, h, 6, false, true)
      }
      ctx.restore()
    },
    []
  )

  const updateA4Canvas = useCallback(() => {
    const canvas = a4CanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const isLandscape = orientation === 'landscape'

    let baseW = 595
    let baseH = 842
    if (paperSize === 'Legal') {
      baseW = 595
      baseH = 1008
    } else if (paperSize === '4x6') {
      baseW = 400
      baseH = 600
    }
    canvas.width = isLandscape ? baseH : baseW
    canvas.height = isLandscape ? baseW : baseH

    const w = canvas.width
    const h = canvas.height

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)

    const refW = isLandscape ? baseH : baseW
    const cardW = Math.round(refW * (85.6 / 210.0))
    const cardH = Math.round(cardW / 1.586)
    const cardGap = Math.round(h * 0.03)

    if (cardLayout === 'both') {
      const totalCardsH = cardH * 2 + cardGap
      const startY =
        placement === 'center' ? Math.max(10, Math.round((h - totalCardsH) / 2)) : Math.round(h * 0.045)
      const cardX = Math.round((w - cardW) / 2)

      drawCardSlot(ctx, frontProcessed, cardX, startY, cardW, cardH, t.frontCardPlaceholder)
      drawCardSlot(ctx, backProcessed, cardX, startY + cardH + cardGap, cardW, cardH, t.backCardPlaceholder)
    } else if (cardLayout === 'front_only') {
      const startY =
        placement === 'center' ? Math.max(10, Math.round((h - cardH) / 2)) : Math.round(h * 0.045)
      const cardX = Math.round((w - cardW) / 2)
      drawCardSlot(ctx, frontProcessed, cardX, startY, cardW, cardH, t.frontCardPlaceholder)
    } else if (cardLayout === 'back_only') {
      const startY =
        placement === 'center' ? Math.max(10, Math.round((h - cardH) / 2)) : Math.round(h * 0.045)
      const cardX = Math.round((w - cardW) / 2)
      drawCardSlot(ctx, backProcessed, cardX, startY, cardW, cardH, t.backCardPlaceholder)
    }

    if (placement === 'top' && !isLandscape && cardLayout === 'both') {
      ctx.save()
      ctx.strokeStyle = '#e2e8f0'
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.moveTo(20, h / 2)
      ctx.lineTo(w - 20, h / 2)
      ctx.stroke()
      ctx.restore()
    }
  }, [orientation, paperSize, cardLayout, placement, frontProcessed, backProcessed, drawCardSlot, t])

  useEffect(() => {
    if (mode === 'card') {
      updateA4Canvas()
    }
  }, [mode, updateA4Canvas])

  // -------------------------------------------------------------
  // 4-Corner Crop & Perspective Straightening Modal
  // -------------------------------------------------------------
  const [cropModalOpen, setCropModalOpen] = useState(false)
  const [cropTarget, setCropTarget] = useState<'front' | 'back' | 'doc'>('front')
  const [cropImgSource, setCropImgSource] = useState<HTMLCanvasElement | HTMLImageElement | null>(null)
  const [cropCorners, setCropCorners] = useState<Point2D[]>([])
  const [activePinIndex, setActivePinIndex] = useState<number>(-1)
  const [activeEdgeIndex, setActiveEdgeIndex] = useState<number>(-1)

  const cropCanvasRef = useRef<HTMLCanvasElement>(null)
  const cropLoupeRef = useRef<HTMLDivElement>(null)
  const loupeCanvasRef = useRef<HTMLCanvasElement>(null)
  const dragStartRef = useRef<{ pos: Point2D; corners: Point2D[] } | null>(null)

  const runAutoDetect = useCallback(
    async (src: HTMLCanvasElement | HTMLImageElement, target?: 'front' | 'back' | 'doc') => {
      const tType = target || cropTarget
      const corners = await detectCardCorners(src, tType)
      setCropCorners(corners)
    },
    [cropTarget]
  )

  const openCropModal = (target: 'front' | 'back' | 'doc', e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault()
      e.stopPropagation()
    }
    setCropTarget(target)
    let src: HTMLCanvasElement | HTMLImageElement | null = null
    if (target === 'front') src = frontOriginal
    else if (target === 'back') src = backOriginal
    else if (target === 'doc') src = docImageObj

    if (!src) return
    setCropImgSource(src)
    setCropModalOpen(true)
    lazyLoadOpenCV().catch(() => {})
    runAutoDetect(src, target)
  }

  const drawCropCanvas = useCallback(() => {
    const canvas = cropCanvasRef.current
    if (!canvas || !cropImgSource || cropCorners.length < 4) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const srcW =
      'width' in cropImgSource ? cropImgSource.width : (cropImgSource as HTMLImageElement).naturalWidth
    const srcH =
      'height' in cropImgSource ? cropImgSource.height : (cropImgSource as HTMLImageElement).naturalHeight
    canvas.width = srcW
    canvas.height = srcH

    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(cropImgSource, 0, 0)

    ctx.save()
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)'
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    ctx.globalCompositeOperation = 'destination-out'
    ctx.beginPath()
    ctx.moveTo(cropCorners[0].x, cropCorners[0].y)
    ctx.lineTo(cropCorners[1].x, cropCorners[1].y)
    ctx.lineTo(cropCorners[2].x, cropCorners[2].y)
    ctx.lineTo(cropCorners[3].x, cropCorners[3].y)
    ctx.closePath()
    ctx.fill()
    ctx.restore()

    // Rule-of-thirds overlay
    ctx.save()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
    ctx.lineWidth = 1.5
    const [tl, tr, br, bl] = cropCorners
    for (let tStep = 1; tStep <= 2; tStep++) {
      const frac = tStep / 3
      const lx = tl.x + (bl.x - tl.x) * frac
      const ly = tl.y + (bl.y - tl.y) * frac
      const rx = tr.x + (br.x - tr.x) * frac
      const ry = tr.y + (br.y - tr.y) * frac
      ctx.beginPath()
      ctx.moveTo(lx, ly)
      ctx.lineTo(rx, ry)
      ctx.stroke()

      const tx = tl.x + (tr.x - tl.x) * frac
      const ty = tl.y + (tr.y - tl.y) * frac
      const bx = bl.x + (br.x - bl.x) * frac
      const by = bl.y + (br.y - bl.y) * frac
      ctx.beginPath()
      ctx.moveTo(tx, ty)
      ctx.lineTo(bx, by)
      ctx.stroke()
    }
    ctx.restore()

    // Quad outline & handles
    ctx.save()
    ctx.strokeStyle = '#2563eb'
    ctx.lineWidth = Math.max(3.5, Math.round(canvas.width / 220))
    ctx.beginPath()
    ctx.moveTo(cropCorners[0].x, cropCorners[0].y)
    ctx.lineTo(cropCorners[1].x, cropCorners[1].y)
    ctx.lineTo(cropCorners[2].x, cropCorners[2].y)
    ctx.lineTo(cropCorners[3].x, cropCorners[3].y)
    ctx.closePath()
    ctx.stroke()

    const edgeRadius = Math.max(7, Math.round(canvas.width / 110))
    for (let eIdx = 0; eIdx < 4; eIdx++) {
      const p1 = cropCorners[eIdx]
      const p2 = cropCorners[(eIdx + 1) % 4]
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }
      ctx.beginPath()
      ctx.arc(mid.x, mid.y, edgeRadius, 0, Math.PI * 2)
      ctx.fillStyle = eIdx === activeEdgeIndex ? '#38bdf8' : '#ffffff'
      ctx.fill()
      ctx.lineWidth = 2.5
      ctx.strokeStyle = '#2563eb'
      ctx.stroke()
    }

    const pinRadius = Math.max(15, Math.round(canvas.width / 50))
    cropCorners.forEach((pt, idx) => {
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, pinRadius, 0, Math.PI * 2)
      ctx.fillStyle = '#ffffff'
      ctx.fill()
      ctx.lineWidth = 4
      ctx.strokeStyle = idx === activePinIndex ? '#38bdf8' : '#2563eb'
      ctx.stroke()

      ctx.beginPath()
      ctx.arc(pt.x, pt.y, pinRadius * 0.35, 0, Math.PI * 2)
      ctx.fillStyle = idx === activePinIndex ? '#38bdf8' : '#2563eb'
      ctx.fill()
    })
    ctx.restore()
  }, [cropImgSource, cropCorners, activePinIndex, activeEdgeIndex])

  useEffect(() => {
    if (cropModalOpen) {
      drawCropCanvas()
    }
  }, [cropModalOpen, drawCropCanvas])

  const updateLoupe = useCallback(
    (screenX: number, screenY: number, cornerX: number, cornerY: number) => {
      const loupe = cropLoupeRef.current
      const lCanvas = loupeCanvasRef.current
      if (!loupe || !lCanvas || !cropImgSource) return
      loupe.style.display = 'block'

      const loupeRadius = 55
      const loupeTop = Math.max(10, screenY - 140)
      const loupeLeft = Math.max(10, Math.min(window.innerWidth - 120, screenX - loupeRadius))
      loupe.style.top = `${loupeTop}px`
      loupe.style.left = `${loupeLeft}px`

      const lCtx = lCanvas.getContext('2d')
      if (!lCtx) return
      const zoom = 2.5
      const lw = lCanvas.width
      const lh = lCanvas.height
      lCtx.clearRect(0, 0, lw, lh)

      const srcSize = lw / zoom
      const sx = cornerX - srcSize / 2
      const sy = cornerY - srcSize / 2

      lCtx.drawImage(cropImgSource, sx, sy, srcSize, srcSize, 0, 0, lw, lh)
    },
    [cropImgSource]
  )

  const hideLoupe = useCallback(() => {
    if (cropLoupeRef.current) {
      cropLoupeRef.current.style.display = 'none'
    }
  }, [])

  const snapCornerToEdge = useCallback(
    (cornerIdx: number, corners: Point2D[]) => {
      if (!cropImgSource) return
      const pt = corners[cornerIdx]
      const searchRadius = 24
      const srcW =
        'width' in cropImgSource ? cropImgSource.width : (cropImgSource as HTMLImageElement).naturalWidth
      const srcH =
        'height' in cropImgSource ? cropImgSource.height : (cropImgSource as HTMLImageElement).naturalHeight

      const minX = Math.max(2, Math.round(pt.x - searchRadius))
      const maxX = Math.min(srcW - 3, Math.round(pt.x + searchRadius))
      const minY = Math.max(2, Math.round(pt.y - searchRadius))
      const maxY = Math.min(srcH - 3, Math.round(pt.y + searchRadius))
      const w = maxX - minX + 1
      const h = maxY - minY + 1
      if (w <= 4 || h <= 4) return

      const pCanvas = document.createElement('canvas')
      pCanvas.width = w
      pCanvas.height = h
      const pCtx = pCanvas.getContext('2d')
      if (!pCtx) return
      pCtx.drawImage(cropImgSource, minX, minY, w, h, 0, 0, w, h)
      const pData = pCtx.getImageData(0, 0, w, h).data

      let bestX = pt.x
      let bestY = pt.y
      let maxG = 0

      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const getL = (px: number, py: number) => {
            const i = (py * w + px) * 4
            return 0.299 * pData[i] + 0.587 * pData[i + 1] + 0.114 * pData[i + 2]
          }
          const gx = -getL(x - 1, y) + getL(x + 1, y)
          const gy = -getL(x, y - 1) + getL(x, y + 1)
          const g = Math.hypot(gx, gy)
          if (g > maxG) {
            maxG = g
            bestX = minX + x
            bestY = minY + y
          }
        }
      }

      if (maxG > 35 && Math.hypot(bestX - pt.x, bestY - pt.y) <= searchRadius) {
        corners[cornerIdx].x = bestX
        corners[cornerIdx].y = bestY
      }
    },
    [cropImgSource]
  )

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = cropCanvasRef.current
    if (!canvas || cropCorners.length < 4) return
    canvas.setPointerCapture(e.pointerId)

    const rect = canvas.getBoundingClientRect()
    const scaleX = rect.width / canvas.width
    const scaleY = rect.height / canvas.height
    const clientX = e.clientX
    const clientY = e.clientY

    let foundPin = -1
    let minCornerDist = Infinity
    const cornerTouchRadius = 44

    cropCorners.forEach((pt, idx) => {
      const screenX = rect.left + pt.x * scaleX
      const screenY = rect.top + pt.y * scaleY
      const dist = Math.hypot(screenX - clientX, screenY - clientY)
      if (dist < cornerTouchRadius && dist < minCornerDist) {
        minCornerDist = dist
        foundPin = idx
      }
    })

    let foundEdge = -1
    if (foundPin === -1) {
      const edgeTouchRadius = 38
      let minEdgeDist = Infinity
      for (let eIdx = 0; eIdx < 4; eIdx++) {
        const p1 = cropCorners[eIdx]
        const p2 = cropCorners[(eIdx + 1) % 4]
        const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }
        const screenX = rect.left + mid.x * scaleX
        const screenY = rect.top + mid.y * scaleY
        const dist = Math.hypot(screenX - clientX, screenY - clientY)
        if (dist < edgeTouchRadius && dist < minEdgeDist) {
          minEdgeDist = dist
          foundEdge = eIdx
        }
      }
    }

    setActivePinIndex(foundPin)
    setActiveEdgeIndex(foundEdge)

    const canvasX = (clientX - rect.left) * (canvas.width / rect.width)
    const canvasY = (clientY - rect.top) * (canvas.height / rect.height)

    if (foundPin !== -1) {
      updateLoupe(clientX, clientY, cropCorners[foundPin].x, cropCorners[foundPin].y)
    } else if (foundEdge !== -1) {
      dragStartRef.current = {
        pos: { x: canvasX, y: canvasY },
        corners: cropCorners.map(p => ({ x: p.x, y: p.y })),
      }
    }
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = cropCanvasRef.current
    if (!canvas) return
    if (activePinIndex === -1 && activeEdgeIndex === -1) return

    const rect = canvas.getBoundingClientRect()
    const clientX = e.clientX
    const clientY = e.clientY
    const canvasX = Math.max(0, Math.min(canvas.width, (clientX - rect.left) * (canvas.width / rect.width)))
    const canvasY = Math.max(0, Math.min(canvas.height, (clientY - rect.top) * (canvas.height / rect.height)))

    if (activePinIndex !== -1) {
      setCropCorners(prev => {
        const next = [...prev]
        next[activePinIndex] = { x: canvasX, y: canvasY }
        return next
      })
      updateLoupe(clientX, clientY, canvasX, canvasY)
    } else if (activeEdgeIndex !== -1 && dragStartRef.current) {
      const dx = canvasX - dragStartRef.current.pos.x
      const dy = canvasY - dragStartRef.current.pos.y
      const startCorners = dragStartRef.current.corners
      const idx1 = activeEdgeIndex
      const idx2 = (activeEdgeIndex + 1) % 4

      setCropCorners(prev => {
        const next = [...prev]
        next[idx1] = {
          x: Math.max(0, Math.min(canvas.width, startCorners[idx1].x + dx)),
          y: Math.max(0, Math.min(canvas.height, startCorners[idx1].y + dy)),
        }
        next[idx2] = {
          x: Math.max(0, Math.min(canvas.width, startCorners[idx2].x + dx)),
          y: Math.max(0, Math.min(canvas.height, startCorners[idx2].y + dy)),
        }
        return next
      })
    }
  }

  const handlePointerUp = () => {
    if (activePinIndex !== -1) {
      setCropCorners(prev => {
        const next = [...prev]
        snapCornerToEdge(activePinIndex, next)
        return next
      })
      setActivePinIndex(-1)
    }
    setActiveEdgeIndex(-1)
    dragStartRef.current = null
    hideLoupe()
  }

  const applyCropAndClose = () => {
    if (!cropImgSource || cropCorners.length < 4) return
    const [tl, tr, br, bl] = cropCorners
    const topW = Math.hypot(tr.x - tl.x, tr.y - tl.y)
    const botW = Math.hypot(br.x - bl.x, br.y - bl.y)
    const leftH = Math.hypot(bl.x - tl.x, bl.y - tl.y)
    const rightH = Math.hypot(br.x - tr.x, br.y - tr.y)

    const targetW = Math.round(Math.max(topW, botW))
    let targetH = Math.round(Math.max(leftH, rightH))

    if (cropTarget === 'front' || cropTarget === 'back') {
      targetH = Math.round(targetW / 1.58577)
    }

    const srcW =
      'width' in cropImgSource ? cropImgSource.width : (cropImgSource as HTMLImageElement).naturalWidth
    const srcH =
      'height' in cropImgSource ? cropImgSource.height : (cropImgSource as HTMLImageElement).naturalHeight

    const warpedCanvas = warpPerspective(cropImgSource, srcW, srcH, { tl, tr, br, bl }, targetW, targetH)

    const croppedImg = new Image()
    croppedImg.onload = () => {
      if (cropTarget === 'front') {
        setFrontOriginal(croppedImg)
        processCard(croppedImg, frontRotation, docFilter, setFrontProcessed)
      } else if (cropTarget === 'back') {
        setBackOriginal(croppedImg)
        processCard(croppedImg, backRotation, docFilter, setBackProcessed)
      } else if (cropTarget === 'doc') {
        setDocImageObj(croppedImg)
        setDocPreviewUrl(croppedImg.src)
        warpedCanvas.toBlob(
          blob => {
            if (blob) {
              const originalName = selectedDocFile?.name || 'document.jpg'
              const cleanName = originalName.replace(/\.[^/.]+$/, '') + '.jpg'
              const croppedFile = new File([blob], cleanName, { type: 'image/jpeg' })
              setSelectedDocFile(croppedFile)
            }
          },
          'image/jpeg',
          0.95
        )
      }
      setCropModalOpen(false)
      hideLoupe()
    }
    croppedImg.src = warpedCanvas.toDataURL('image/jpeg', 0.95)
  }

  // Validated Card Image Loader
  const handleCardFile = (e: React.ChangeEvent<HTMLInputElement>, side: 'front' | 'back') => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    const check = validateUploadFile(file, 'card')
    if (!check.valid) {
      setInlineError(check.error)
      return
    }
    setInlineError('')

    lazyLoadOpenCV().catch(() => {})
    const reader = new FileReader()
    reader.onload = ev => {
      const img = new Image()
      img.onload = () => {
        const maxD = 1800
        let finalCanvasOrImg: HTMLCanvasElement | HTMLImageElement = img
        if (img.width > maxD || img.height > maxD) {
          const s = maxD / Math.max(img.width, img.height)
          const dc = document.createElement('canvas')
          dc.width = Math.round(img.width * s)
          dc.height = Math.round(img.height * s)
          dc.getContext('2d')?.drawImage(img, 0, 0, dc.width, dc.height)
          finalCanvasOrImg = dc
        }

        if (side === 'front') {
          setFrontOriginal(finalCanvasOrImg)
          setFrontRotation(0)
          processCard(finalCanvasOrImg, 0, docFilter, setFrontProcessed)
        } else {
          setBackOriginal(finalCanvasOrImg)
          setBackRotation(0)
          processCard(finalCanvasOrImg, 0, docFilter, setBackProcessed)
        }

        setCropTarget(side)
        setCropImgSource(finalCanvasOrImg)
        setCropModalOpen(true)
        runAutoDetect(finalCanvasOrImg, side)
      }
      img.onerror = () => setInlineError('Could not read the selected image file.')
      img.src = ev.target?.result as string
    }
    reader.readAsDataURL(file)
  }

  // Validated Document Loader
  const handleDocFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    const check = validateUploadFile(file, 'document')
    if (!check.valid) {
      setInlineError(check.error)
      return
    }
    setInlineError('')
    setSelectedDocFile(file)

    if (file.type.startsWith('image/')) {
      lazyLoadOpenCV().catch(() => {})
      const reader = new FileReader()
      reader.onload = ev => {
        const img = new Image()
        img.onload = () => {
          setDocImageObj(img)
          setDocPreviewUrl(img.src)
        }
        img.src = ev.target?.result as string
      }
      reader.readAsDataURL(file)
    } else {
      setDocImageObj(null)
      setDocPreviewUrl('')
    }
  }

  // -------------------------------------------------------------
  // Generate 300 DPI High-Resolution A4 Sheet Blob
  // -------------------------------------------------------------
  const generateHighResA4Blob = async (): Promise<Blob> => {
    const printCanvas = document.createElement('canvas')
    const isLandscape = orientation === 'landscape'

    let printW = 2480
    let printH = 3508
    if (paperSize === 'Legal') {
      printW = 2480
      printH = 4200
    } else if (paperSize === '4x6') {
      printW = 1200
      printH = 1800
    }

    printCanvas.width = isLandscape ? printH : printW
    printCanvas.height = isLandscape ? printW : printH
    const ctx = printCanvas.getContext('2d')!
    const w = printCanvas.width
    const h = printCanvas.height

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)

    const refW = isLandscape ? printH : printW
    const cardW = Math.round(refW * (85.6 / 210.0))
    const cardH = Math.round(cardW / 1.586)
    const cardGap = Math.round(h * 0.03)

    if (cardLayout === 'both') {
      const totalCardsH = cardH * 2 + cardGap
      const startY =
        placement === 'center' ? Math.max(20, Math.round((h - totalCardsH) / 2)) : Math.round(h * 0.045)
      const cardX = Math.round((w - cardW) / 2)

      if (frontProcessed) ctx.drawImage(frontProcessed, cardX, startY, cardW, cardH)
      if (backProcessed) ctx.drawImage(backProcessed, cardX, startY + cardH + cardGap, cardW, cardH)
    } else if (cardLayout === 'front_only') {
      const startY =
        placement === 'center' ? Math.max(20, Math.round((h - cardH) / 2)) : Math.round(h * 0.045)
      const cardX = Math.round((w - cardW) / 2)
      if (frontProcessed) ctx.drawImage(frontProcessed, cardX, startY, cardW, cardH)
    } else if (cardLayout === 'back_only') {
      const startY =
        placement === 'center' ? Math.max(20, Math.round((h - cardH) / 2)) : Math.round(h * 0.045)
      const cardX = Math.round((w - cardW) / 2)
      if (backProcessed) ctx.drawImage(backProcessed, cardX, startY, cardW, cardH)
    }

    return new Promise((resolve, reject) => {
      printCanvas.toBlob(
        blob => (blob ? resolve(blob) : reject(new Error('Failed to generate print sheet'))),
        'image/jpeg',
        0.96
      )
    })
  }

  // -------------------------------------------------------------
  // Submit Print Job to Supabase Cloud Storage + Database
  // -------------------------------------------------------------
  const handleSubmit = async () => {
    setInlineError('')
    const trimmedName = customerName.trim().slice(0, 80)
    if (!trimmedName) {
      setInlineError(t.alertEnterName)
      return
    }

    let payloadBlob: Blob | File
    let fileName: string
    const isCard = mode === 'card'

    if (isCard) {
      if (!frontOriginal && !backOriginal) {
        setInlineError(t.alertUploadCard)
        return
      }
      setIsSubmitting(true)
      setSubmitProgress(15)
      try {
        payloadBlob = await generateHighResA4Blob()
      } catch {
        setInlineError('Could not prepare card print sheet. Please retry.')
        setIsSubmitting(false)
        return
      }
      fileName = `${sanitizeFileName(trimmedName)}_IDCard_A4.jpg`
    } else {
      if (!selectedDocFile) {
        setInlineError(t.alertSelectDoc)
        return
      }
      const recheck = validateUploadFile(selectedDocFile, 'document')
      if (!recheck.valid) {
        setInlineError(recheck.error)
        return
      }
      setIsSubmitting(true)
      setSubmitProgress(15)
      payloadBlob = selectedDocFile
      fileName = selectedDocFile.name
    }

    try {
      // 0A. Check Shop Online Heartbeat
      const { data: latestShop } = await supabase
        .from('shops')
        .select('last_active_at')
        .eq('shop_unique_id', shopId)
        .maybeSingle()

      if (latestShop && !isShopLive((latestShop as ShopRecord).last_active_at)) {
        setIsShopOnline(false)
        setInlineError(t.offlineBody)
        setIsSubmitting(false)
        return
      }

      // 0B. Rate Limit Check (Max 3 pending jobs per client_session_id)
      const { count: pendingCount, error: countErr } = await supabase
        .from('print_jobs')
        .select('id', { count: 'exact', head: true })
        .eq('shop_unique_id', shopId)
        .eq('status', 'pending')
        .eq('client_session_id', clientSessionId)

      if (!countErr && (pendingCount ?? 0) >= 3) {
        setInlineError(t.rateLimitMsg)
        setIsSubmitting(false)
        return
      }

      setSubmitProgress(45)
      const cleanFileName = sanitizeFileName(fileName)
      const timestamp = Date.now()
      const storagePath = `${sanitizeShopId(shopId)}/${timestamp}_${cleanFileName}`

      // 1. Upload to Supabase Storage 'temp_docs' bucket
      const { error: uploadError } = await supabase.storage
        .from('temp_docs')
        .upload(storagePath, payloadBlob, {
          cacheControl: '3600',
          upsert: false,
          contentType: payloadBlob.type || 'image/jpeg',
        })

      if (uploadError) {
        throw new Error(uploadError.message || 'Cloud storage upload failed')
      }

      setSubmitProgress(75)

      // 2. Get Storage URL (preserving existing public bucket architecture)
      const { data: publicUrlData } = supabase.storage.from('temp_docs').getPublicUrl(storagePath)
      const fileUrl = publicUrlData.publicUrl

      setSubmitProgress(90)

      // 3. Format customer metadata for NEPrint Desktop queue
      const printDetailsStr = `${copies} ${copies > 1 ? 'Copies' : 'Copy'} · ${colorMode === 'bw' ? 'B&W' : 'Color'} · ${paperSize} (${orientation})${
        isCard ? ' · CR80 ' + cardLayout : ' · ' + (docSides === 'single' ? '1-Sided' : 'Duplex')
      }`
      const formattedCustomer = `${trimmedName} [${printDetailsStr}]`

      // 4. Insert row into print_jobs table
      let { error: jobError } = await supabase.from('print_jobs').insert([
        {
          shop_unique_id: shopId,
          customer_name: formattedCustomer,
          file_url: fileUrl,
          status: 'pending',
          client_session_id: clientSessionId,
        },
      ])

      if (jobError && jobError.message?.toLowerCase().includes('client_session_id')) {
        const retry = await supabase.from('print_jobs').insert([
          {
            shop_unique_id: shopId,
            customer_name: formattedCustomer,
            file_url: fileUrl,
            status: 'pending',
          },
        ])
        jobError = retry.error
      }

      if (jobError) {
        throw new Error(jobError.message || 'Failed to register print job')
      }

      setSubmitProgress(100)
      setSuccessJob({
        customer: trimmedName,
        details: printDetailsStr,
        shop: shopDetails?.shop_name || shopId,
        fileName: cleanFileName,
      })
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err: unknown) {
      setInlineError(
        `${t.alertUploadFail} ${err instanceof Error ? `(${err.message})` : ''}`.trim()
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const resetForm = () => {
    setSelectedDocFile(null)
    setDocImageObj(null)
    setDocPreviewUrl('')
    setFrontOriginal(null)
    setFrontProcessed(null)
    setBackOriginal(null)
    setBackProcessed(null)
    setSuccessJob(null)
    setSubmitProgress(0)
    setInlineError('')
  }

  if (isInitialLoading) {
    return (
      <div className="min-h-screen bg-[#0b1220] flex flex-col items-center justify-center gap-5 px-4">
        <div className="w-[80px] h-[80px] rounded-[20px] bg-white flex items-center justify-center shadow-xl">
          <div className="loader"></div>
        </div>
        <div className="text-center">
          <div className="text-base font-extrabold text-white tracking-tight">{t.portalTitle}</div>
          <div className="text-[11px] text-slate-400 font-semibold tracking-[0.12em] mt-1">
            {t.tagline}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#0b1220] text-slate-100 antialiased pb-14 selection:bg-blue-600 selection:text-white">
      {/* Top Bar: Clean 3-Zone Header */}
      <header className="bg-[#111c33]/95 backdrop-blur-md border-b border-slate-800 sticky top-0 z-30 px-4 py-3">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-3">
          <BrandMark product="Upload" size="sm" inverted />

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleLanguage}
              className="h-9 px-3 rounded-lg bg-[#0b1220] border border-slate-800 text-slate-200 hover:border-blue-500 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-blue-400" />
              <span>{t.langLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => navigateTo('/shop-panel')}
              className="h-9 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.shopLogin}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Mobile-First Container */}
      <main className="max-w-xl mx-auto px-4 mt-5 flex flex-col gap-4">
        {/* Connected Shop Banner */}
        <section className="bg-[#111c33] border border-slate-800 rounded-xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-blue-600/15 border border-blue-500/25 text-blue-400 flex items-center justify-center shrink-0">
                <Store className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-white truncate">
                  {shopDetails?.shop_name || shopId}
                </div>
                <div className="text-xs text-slate-400 flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-blue-400">{shopId}</span>
                  <span aria-hidden="true">·</span>
                  {isShopOnline ? (
                    <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {t.cloudOnline}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-red-400 font-semibold">
                      <CircleOff className="w-3.5 h-3.5" />
                      {t.cloudOffline}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setShowShopSwitcher(v => !v)
                setShopInput(shopId)
              }}
              className="text-xs font-semibold text-blue-400 hover:text-blue-300 px-2.5 py-1.5 rounded-lg border border-slate-800 bg-[#0b1220] transition-colors whitespace-nowrap cursor-pointer"
            >
              {t.changeShop}
            </button>
          </div>

          {showShopSwitcher && (
            <form onSubmit={handleSwitchShop} className="flex items-center gap-2 pt-2 border-t border-slate-800">
              <input
                type="text"
                value={shopInput}
                onChange={e => setShopInput(e.target.value)}
                placeholder={t.shopIdPlaceholder}
                className="flex-1 h-10 px-3 bg-[#0b1220] border border-slate-700 focus:border-blue-500 rounded-lg text-xs font-mono text-white placeholder-slate-500 outline-none"
              />
              <button
                type="submit"
                className="h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                {t.connectShop}
              </button>
            </form>
          )}
        </section>

        {/* Inline Accessible Error Banner */}
        {inlineError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs flex items-start justify-between gap-2.5"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{inlineError}</span>
            </div>
            <button
              type="button"
              onClick={() => setInlineError('')}
              aria-label="Dismiss error"
              className="text-red-300 hover:text-white p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {!isShopOnline ? (
          <section className="bg-[#111c33] border border-red-500/30 rounded-2xl p-6 sm:p-8 text-center flex flex-col items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">{t.offlineHeading}</h2>
              <p className="text-xs text-slate-300 leading-relaxed mt-1.5 max-w-sm mx-auto">
                {t.offlineBody}
              </p>
            </div>
            <button
              type="button"
              disabled={isCheckingStatus}
              onClick={() => fetchShopStatus(shopId, false)}
              className="mt-1 h-11 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCheckingStatus ? 'animate-spin' : ''}`} />
              <span>{t.offlineRetry}</span>
            </button>
          </section>
        ) : !successJob ? (
          <section className="bg-[#111c33] border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
            {/* Customer Name */}
            <div>
              <div className="flex items-center justify-between mb-1.5 gap-2">
                <label htmlFor="customer-name" className="text-xs font-semibold text-slate-200">
                  {t.customerNameLabel}{' '}
                  <span className="text-slate-400 font-normal">{t.customerNameHint}</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const newName = `Customer #${Math.floor(1000 + Math.random() * 9000)}`
                    setCustomerName(newName)
                    try {
                      localStorage.setItem('nearby_customer_name', newName)
                    } catch {}
                  }}
                  className="text-[11px] text-blue-400 hover:text-blue-300 font-semibold transition-colors whitespace-nowrap cursor-pointer"
                >
                  {t.randomizeName}
                </button>
              </div>
              <input
                id="customer-name"
                type="text"
                maxLength={80}
                value={customerName}
                onChange={e => {
                  setCustomerName(e.target.value)
                  try {
                    localStorage.setItem('nearby_customer_name', e.target.value)
                  } catch {}
                }}
                placeholder={t.customerPlaceholder}
                className="w-full h-11 px-3.5 bg-[#0b1220] border border-slate-800 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl text-sm text-white placeholder-slate-500 outline-none transition-all"
                required
              />
            </div>

            {/* Mode Segmented Tabs */}
            <div className="grid grid-cols-2 gap-1.5 bg-[#0b1220] p-1 rounded-xl border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMode('doc')
                  setInlineError('')
                }}
                className={`min-h-[40px] py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  mode === 'doc'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t.tabDoc}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('card')
                  setInlineError('')
                }}
                className={`min-h-[40px] py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  mode === 'card'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t.tabCard}</span>
              </button>
            </div>

            {/* Document Mode Section */}
            {mode === 'doc' && (
              <div className="flex flex-col gap-4">
                {!selectedDocFile ? (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => docInputRef.current?.click()}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') docInputRef.current?.click()
                    }}
                    className="border-2 border-dashed border-slate-700 hover:border-blue-500 rounded-xl p-7 text-center bg-[#0b1220] cursor-pointer transition-colors flex flex-col items-center gap-2"
                  >
                    <input
                      ref={docInputRef}
                      type="file"
                      accept=".pdf,image/png,image/jpeg,image/webp"
                      onChange={handleDocFile}
                      className="hidden"
                    />
                    <div className="w-11 h-11 rounded-xl bg-blue-600/15 text-blue-400 flex items-center justify-center">
                      <Upload className="w-5 h-5" />
                    </div>
                    <div className="text-sm font-semibold text-white">{t.uploadDocTitle}</div>
                    <div className="text-xs text-slate-400">{t.uploadDocSub}</div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between p-3.5 bg-[#0b1220] border border-slate-800 rounded-xl gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {docPreviewUrl ? (
                        <img
                          src={docPreviewUrl}
                          alt="Selected document preview"
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 object-cover rounded-lg border border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-lg bg-blue-600/15 border border-blue-500/25 flex items-center justify-center text-blue-400 shrink-0">
                          <FileText className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">
                          {selectedDocFile.name}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                          {(selectedDocFile.size / (1024 * 1024)).toFixed(2)} MB · Ready to upload
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {docImageObj && (
                        <button
                          type="button"
                          onClick={e => openCropModal('doc', e)}
                          className="h-8 px-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Crop className="w-3.5 h-3.5" />
                          <span>{t.cropBtn}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="Remove file"
                        onClick={() => {
                          setSelectedDocFile(null)
                          setDocImageObj(null)
                          setDocPreviewUrl('')
                        }}
                        className="h-8 w-8 bg-red-500/15 hover:bg-red-500/25 text-red-400 border border-red-500/30 rounded-lg flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Print Sides (Duplex) */}
                <div>
                  <label className="block text-xs font-semibold text-slate-200 mb-1.5">
                    {t.docSidesLabel}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDocSides('single')}
                      className={`min-h-[40px] py-2 px-3 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                        docSides === 'single'
                          ? 'border-blue-500 bg-blue-600/15 text-blue-300'
                          : 'border-slate-800 bg-[#0b1220] text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      {t.sideSingle}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDocSides('double')}
                      className={`min-h-[40px] py-2 px-3 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                        docSides === 'double'
                          ? 'border-blue-500 bg-blue-600/15 text-blue-300'
                          : 'border-slate-800 bg-[#0b1220] text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      {t.sideDouble}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Card Mode Section */}
            {mode === 'card' && (
              <div className="flex flex-col gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-200 mb-1.5">
                    {t.cardLayoutLabel}
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ['both', t.layoutBoth],
                        ['front_only', t.layoutFront],
                        ['back_only', t.layoutBack],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setCardLayout(val)}
                        className={`min-h-[40px] py-2 px-2 rounded-lg text-xs font-semibold border transition-all text-center cursor-pointer ${
                          cardLayout === val
                            ? 'border-blue-500 bg-blue-600/15 text-blue-300'
                            : 'border-slate-800 bg-[#0b1220] text-slate-400 hover:border-slate-700'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Card Upload Grid */}
                <div className={`grid gap-3 ${cardLayout === 'both' ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  {(cardLayout === 'both' || cardLayout === 'front_only') && (
                    <div
                      onClick={() => {
                        if (!frontProcessed && frontInputRef.current) frontInputRef.current.click()
                      }}
                      className="border-2 border-dashed border-slate-700 hover:border-blue-500 rounded-xl aspect-[1.586] flex flex-col items-center justify-center relative bg-[#0b1220] overflow-hidden cursor-pointer transition-colors"
                    >
                      <input
                        ref={frontInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,.jpg,.jpeg,.png"
                        onChange={e => handleCardFile(e, 'front')}
                        className="hidden"
                      />
                      {!frontProcessed ? (
                        <div className="text-center p-2 flex flex-col items-center gap-1">
                          <Camera className="w-5 h-5 text-blue-400" />
                          <div className="text-xs font-semibold text-slate-200">{t.frontTitle}</div>
                          <div className="text-[10px] text-slate-500">{t.frontHint}</div>
                        </div>
                      ) : (
                        <>
                          <img
                            src={frontProcessed.src}
                            alt="ID card front"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute bottom-1.5 right-1.5 flex gap-1 z-10">
                            <button
                              type="button"
                              onClick={e => openCropModal('front', e)}
                              className="bg-slate-900/90 hover:bg-slate-800 text-white border border-slate-700 px-2 py-1 rounded text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Crop className="w-3 h-3" />
                              {t.cropBtn}
                            </button>
                            <button
                              type="button"
                              aria-label="Rotate front 90 degrees"
                              onClick={e => {
                                e.stopPropagation()
                                setFrontRotation(r => (r + 90) % 360)
                              }}
                              className="bg-slate-900/90 hover:bg-slate-800 text-white border border-slate-700 px-1.5 py-1 rounded text-[10px] font-semibold cursor-pointer"
                            >
                              <RotateCw className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation()
                                frontInputRef.current?.click()
                              }}
                              className="bg-blue-600 hover:bg-blue-700 text-white px-2 py-1 rounded text-[10px] font-semibold cursor-pointer"
                            >
                              {t.btnChange}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {(cardLayout === 'both' || cardLayout === 'back_only') && (
                    <div
                      onClick={() => {
                        if (!backProcessed && backInputRef.current) backInputRef.current.click()
                      }}
                      className="border-2 border-dashed border-slate-700 hover:border-blue-500 rounded-xl aspect-[1.586] flex flex-col items-center justify-center relative bg-[#0b1220] overflow-hidden cursor-pointer transition-colors"
                    >
                      <input
                        ref={backInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,.jpg,.jpeg,.png"
                        onChange={e => handleCardFile(e, 'back')}
                        className="hidden"
                      />
                      {!backProcessed ? (
                        <div className="text-center p-2 flex flex-col items-center gap-1">
                          <Camera className="w-5 h-5 text-blue-400" />
                          <div className="text-xs font-semibold text-slate-200">{t.backTitle}</div>
                          <div className="text-[10px] text-slate-500">{t.backHint}</div>
                        </div>
                      ) : (
                        <>
                          <img
                            src={backProcessed.src}
                            alt="ID card back"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute bottom-1.5 right-1.5 flex gap-1 z-10">
                            <button
                              type="button"
                              onClick={e => openCropModal('back', e)}
                              className="bg-slate-900/90 hover:bg-slate-800 text-white border border-slate-700 px-2 py-1 rounded text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Crop className="w-3 h-3" />
                              {t.cropBtn}
                            </button>
                            <button
                              type="button"
                              aria-label="Rotate back 90 degrees"
                              onClick={e => {
                                e.stopPropagation()
                                setBackRotation(r => (r + 90) % 360)
                              }}
                              className="bg-slate-900/90 hover:bg-slate-800 text-white border border-slate-700 px-1.5 py-1 rounded text-[10px] font-semibold cursor-pointer"
                            >
                              <RotateCw className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation()
                                backInputRef.current?.click()
                              }}
                              className="bg-blue-600 hover:bg-blue-700 text-white px-2 py-1 rounded text-[10px] font-semibold cursor-pointer"
                            >
                              {t.btnChange}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {/* Page Placement */}
                <div>
                  <label className="block text-xs font-semibold text-slate-200 mb-1.5">
                    {t.placementLabel}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPlacement('top')}
                      className={`min-h-[40px] py-2 px-2 rounded-lg text-xs font-semibold border transition-all text-center cursor-pointer ${
                        placement === 'top'
                          ? 'border-blue-500 bg-blue-600/15 text-blue-300'
                          : 'border-slate-800 bg-[#0b1220] text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      {t.placeTop}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPlacement('center')}
                      className={`min-h-[40px] py-2 px-2 rounded-lg text-xs font-semibold border transition-all text-center cursor-pointer ${
                        placement === 'center'
                          ? 'border-blue-500 bg-blue-600/15 text-blue-300'
                          : 'border-slate-800 bg-[#0b1220] text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      {t.placeCenter}
                    </button>
                  </div>
                </div>

                {/* Live A4 Sheet Preview */}
                <div className="bg-[#0b1220] border border-slate-800 rounded-xl p-3.5">
                  <div className="flex items-center justify-between text-xs font-semibold mb-2.5">
                    <span className="text-slate-200">{t.a4PreviewTitle}</span>
                    <span className="text-blue-400">{t.a4PreviewSub}</span>
                  </div>
                  <div className="max-w-[200px] mx-auto shadow-xl rounded overflow-hidden">
                    <canvas
                      ref={a4CanvasRef}
                      width={595}
                      height={842}
                      className="w-full h-auto block bg-white"
                    />
                  </div>
                  <p className="text-[11px] text-slate-400 text-center mt-2.5">{t.a4LayoutDesc}</p>
                </div>

                {/* Enhancement Filter (visible for card / image processing) */}
                <div className="bg-[#0b1220] border border-slate-800 rounded-xl p-3.5">
                  <div className="flex items-center justify-between text-xs font-semibold mb-2.5">
                    <span className="text-slate-200 inline-flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-blue-400" />
                      {t.filterLabel}
                    </span>
                    <span className="text-slate-400 text-[11px]">{t.filterSub}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ['bw', t.filterBwTitle, t.filterBwSub],
                        ['color', t.filterColorTitle, t.filterColorSub],
                        ['original', t.filterOrigTitle, t.filterOrigSub],
                      ] as const
                    ).map(([key, title, sub]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setDocFilter(key)}
                        className={`py-2 px-1.5 rounded-lg border text-center transition-all cursor-pointer ${
                          docFilter === key
                            ? 'border-blue-500 bg-blue-600/15 text-blue-300 font-semibold'
                            : 'border-slate-800 bg-[#111c33] text-slate-400 hover:border-slate-700'
                        }`}
                      >
                        <div className="text-xs">{title}</div>
                        <div className="text-[10px] text-slate-500 font-normal mt-0.5">{sub}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Paper Size & Orientation */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="paper-size" className="block text-xs font-semibold text-slate-200 mb-1.5">
                  {t.paperSizeLabel}
                </label>
                <select
                  id="paper-size"
                  value={paperSize}
                  onChange={e => setPaperSize(e.target.value as 'A4' | 'Legal' | '4x6')}
                  className="w-full h-11 px-3 bg-[#0b1220] border border-slate-800 rounded-xl text-xs font-semibold text-white outline-none focus:border-blue-500"
                >
                  <option value="A4">A4 (Standard)</option>
                  <option value="Legal">Legal (8.5×14&quot;)</option>
                  <option value="4x6">4×6 Photo</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-200 mb-1.5">
                  {t.orientationLabel}
                </label>
                <div className="grid grid-cols-2 h-11 border border-slate-800 rounded-xl overflow-hidden bg-[#0b1220]">
                  <button
                    type="button"
                    onClick={() => setOrientation('portrait')}
                    className={`text-xs font-semibold transition-colors cursor-pointer ${
                      orientation === 'portrait' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {t.portrait}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrientation('landscape')}
                    className={`text-xs font-semibold transition-colors cursor-pointer ${
                      orientation === 'landscape' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {t.landscape}
                  </button>
                </div>
              </div>
            </div>

            {/* Copies & Color Mode */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-200 mb-1.5">
                  {t.copiesLabel}
                </label>
                <div className="flex items-center h-11 border border-slate-800 rounded-xl overflow-hidden bg-[#0b1220]">
                  <button
                    type="button"
                    aria-label="Decrease copies"
                    onClick={() => setCopies(c => Math.max(1, c - 1))}
                    className="w-11 h-full flex items-center justify-center text-slate-300 hover:bg-slate-800 cursor-pointer"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <div className="flex-1 text-center font-bold text-sm text-white tabular-nums">
                    {copies}
                  </div>
                  <button
                    type="button"
                    aria-label="Increase copies"
                    onClick={() => setCopies(c => Math.min(99, c + 1))}
                    className="w-11 h-full flex items-center justify-center text-slate-300 hover:bg-slate-800 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-200 mb-1.5">
                  {t.colorModeLabel}
                </label>
                <div className="grid grid-cols-2 h-11 border border-slate-800 rounded-xl overflow-hidden bg-[#0b1220]">
                  <button
                    type="button"
                    onClick={() => setColorMode('bw')}
                    className={`text-xs font-semibold transition-colors cursor-pointer ${
                      colorMode === 'bw' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {t.btnBw}
                  </button>
                  <button
                    type="button"
                    onClick={() => setColorMode('color')}
                    className={`text-xs font-semibold transition-colors cursor-pointer ${
                      colorMode === 'color' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {t.btnColor}
                  </button>
                </div>
              </div>
            </div>

            {/* Upload Progress Bar */}
            {isSubmitting && (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>{submitProgress > 50 ? t.uploadingFile : t.submitting}</span>
                  <span className="font-mono font-semibold tabular-nums">{submitProgress}%</span>
                </div>
                <div className="w-full h-2 bg-[#0b1220] rounded-full overflow-hidden border border-slate-800">
                  <div
                    className="h-full bg-blue-500 transition-all duration-300"
                    style={{ width: `${submitProgress}%` }}
                  />
                </div>
              </div>
            )}

            {/* Primary Submit CTA */}
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleSubmit}
              className="w-full min-h-[48px] py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-sm rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-blue-900/30 transition-all cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>
                    {submitProgress > 50 ? t.uploadingFile : t.submitting} ({submitProgress}%)
                  </span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>{t.submitBtn}</span>
                </>
              )}
            </button>

            {/* Privacy Footer */}
            <p className="text-[11px] text-slate-400 text-center flex items-center justify-center gap-1.5 leading-relaxed">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>{t.privacyFooter}</span>
            </p>
          </section>
        ) : (
          /* Upload Confirmation Screen */
          <section className="bg-[#111c33] border border-slate-800 rounded-2xl p-6 text-center flex flex-col items-center gap-4">
            <div className="w-14 h-14 bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 rounded-2xl flex items-center justify-center">
              <Check className="w-7 h-7" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">{t.successTitle}</h2>
              <p className="text-xs text-slate-400 mt-1">{t.successSub}</p>
            </div>

            <div className="w-full bg-[#0b1220] border border-slate-800 rounded-xl p-4 text-left text-xs space-y-2.5">
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">{t.resCustomerLabel}</span>
                <span className="font-semibold text-white text-right">{successJob.customer}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">{t.resShopLabel}</span>
                <span className="font-semibold text-blue-400 text-right">{successJob.shop}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Document</span>
                <span className="font-mono text-slate-200 truncate max-w-[200px] text-right">
                  {successJob.fileName}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">{t.resDetailsLabel}</span>
                <span className="font-semibold text-white text-right">{successJob.details}</span>
              </div>
              <div className="flex justify-between gap-4 pt-2 border-t border-slate-800">
                <span className="text-slate-400">{t.resStatusLabel}</span>
                <span className="font-semibold text-emerald-400 inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {t.resStatusVal}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={resetForm}
              className="w-full min-h-[44px] py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-xl transition-colors cursor-pointer"
            >
              {t.printAnotherBtn}
            </button>
          </section>
        )}

        {/* Quiet Platform Footer */}
        <footer className="pt-2 pb-4 flex items-center justify-between text-[11px] text-slate-500">
          <span>NEPrint · Print Smart. Print Anywhere.</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => navigateTo('/shop-panel')}
              className="hover:text-slate-300 transition-colors cursor-pointer"
            >
              NEPrint Web
            </button>
            <button
              type="button"
              onClick={() => navigateTo('/admin')}
              className="hover:text-slate-300 transition-colors cursor-pointer"
            >
              NEPrint Control
            </button>
          </div>
        </footer>
      </main>

      {/* 4-Corner Crop & Perspective Straightening Modal */}
      {cropModalOpen && (
        <div className="fixed inset-0 bg-black/95 z-50 flex flex-col touch-none">
          <div className="p-3.5 px-4 flex items-center justify-between text-white bg-[#111c33] border-b border-slate-800">
            <span className="font-semibold text-sm flex items-center gap-2">
              <Crop className="w-4 h-4 text-blue-400" />
              {t.cropHeader}
            </span>
            <button
              type="button"
              aria-label="Close crop modal"
              onClick={() => {
                setCropModalOpen(false)
                hideLoupe()
              }}
              className="text-slate-400 hover:text-white p-1.5 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 relative flex items-center justify-center p-2.5 overflow-hidden">
            <canvas
              ref={cropCanvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              className="max-w-full max-h-full block shadow-2xl cursor-crosshair touch-none"
            />
          </div>

          <div className="p-3 px-4 flex items-center justify-between bg-[#111c33] border-t border-slate-800 gap-2">
            <button
              type="button"
              onClick={() => {
                if (cropImgSource) runAutoDetect(cropImgSource, cropTarget)
              }}
              className="bg-slate-800 hover:bg-slate-700 text-white px-3.5 py-2.5 rounded-lg text-xs font-semibold border border-slate-700 cursor-pointer"
            >
              {t.cropAutoBtn}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!cropImgSource) return
                const w =
                  'width' in cropImgSource
                    ? cropImgSource.width
                    : (cropImgSource as HTMLImageElement).naturalWidth
                const h =
                  'height' in cropImgSource
                    ? cropImgSource.height
                    : (cropImgSource as HTMLImageElement).naturalHeight
                if (cropTarget === 'doc') {
                  const mX = Math.round(w * 0.08)
                  const mY = Math.round(h * 0.08)
                  setCropCorners([
                    { x: mX, y: mY },
                    { x: w - mX, y: mY },
                    { x: w - mX, y: h - mY },
                    { x: mX, y: h - mY },
                  ])
                } else {
                  const marginX = Math.round(w * 0.08)
                  const cardW = w - 2 * marginX
                  const cardH = Math.min(Math.round(h * 0.84), Math.round(cardW / 1.58577))
                  const startY = Math.max(0, Math.round((h - cardH) / 2))
                  setCropCorners([
                    { x: marginX, y: startY },
                    { x: marginX + cardW, y: startY },
                    { x: marginX + cardW, y: Math.min(h, startY + cardH) },
                    { x: marginX, y: Math.min(h, startY + cardH) },
                  ])
                }
              }}
              className="bg-slate-800 hover:bg-slate-700 text-white px-3.5 py-2.5 rounded-lg text-xs font-semibold border border-slate-700 cursor-pointer"
            >
              {t.cropResetBtn}
            </button>
            <button
              type="button"
              onClick={applyCropAndClose}
              className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-lg text-xs font-bold shadow-md cursor-pointer"
            >
              {t.cropApplyBtn}
            </button>
          </div>
        </div>
      )}

      {/* Magnifying Loupe Overlay */}
      <div
        ref={cropLoupeRef}
        style={{ display: 'none' }}
        className="fixed w-[110px] h-[110px] rounded-full border-[3px] border-white shadow-2xl pointer-events-none z-[150] overflow-hidden bg-black"
      >
        <canvas ref={loupeCanvasRef} width={120} height={120} className="w-full h-full block" />
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="w-[18px] h-[2px] bg-[#38bdf8] shadow-[0_0_4px_rgba(0,0,0,0.8)] absolute" />
          <div className="h-[18px] w-[2px] bg-[#38bdf8] shadow-[0_0_4px_rgba(0,0,0,0.8)] absolute" />
        </div>
      </div>
    </div>
  )
}
