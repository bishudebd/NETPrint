import React from 'react'

export type NEPrintProduct = 'Web' | 'Desktop' | 'Upload' | 'Control'

interface BrandMarkProps {
  product?: NEPrintProduct
  size?: 'sm' | 'md' | 'lg'
  showTagline?: boolean
  inverted?: boolean
}

/**
 * Temporary clean text-based NEPrint identity designed for easy replacement
 * with an official logo asset later.
 */
export function BrandMark({
  product,
  size = 'md',
  showTagline = false,
  inverted = false,
}: BrandMarkProps) {
  const markSizes = {
    sm: 'w-7 h-7 rounded-lg text-xs',
    md: 'w-8 h-8 rounded-lg text-sm',
    lg: 'w-10 h-10 rounded-xl text-base',
  }

  const titleSizes = {
    sm: 'text-base',
    md: 'text-lg',
    lg: 'text-xl',
  }

  return (
    <div className="inline-flex items-center gap-2.5 shrink-0 select-none">
      <span
        aria-hidden="true"
        className={`${markSizes[size]} bg-gradient-to-br from-[#0f1f3d] to-[#2563eb] text-white font-extrabold tracking-tight flex items-center justify-center shadow-sm ring-1 ring-blue-500/30 shrink-0`}
      >
        NE
      </span>
      <div className="flex flex-col leading-none">
        <div className="flex items-baseline gap-1.5 whitespace-nowrap">
          <span
            className={`${titleSizes[size]} font-extrabold tracking-tight ${
              inverted ? 'text-white' : 'text-foreground'
            }`}
          >
            NE<span className="text-blue-600 dark:text-blue-400">Print</span>
          </span>
          {product && (
            <span
              className={`text-xs font-semibold tracking-tight ${
                inverted ? 'text-slate-300' : 'text-muted-foreground'
              }`}
            >
              {product}
            </span>
          )}
        </div>
        {showTagline && (
          <span
            className={`text-[10px] font-semibold tracking-[0.1em] mt-1 ${
              inverted ? 'text-slate-400' : 'text-muted-foreground'
            }`}
          >
            PRINT SMART. PRINT ANYWHERE.
          </span>
        )}
      </div>
    </div>
  )
}
