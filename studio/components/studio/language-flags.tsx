"use client"

import { useId } from "react"
import { FlagOff, Globe } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * Small flags for the prompt language (the dock's language pill, the Übersetzung page).
 * Drawn inline: flag emoji are not shown everywhere on Linux.
 */

const FLAG =
  "h-[11px] w-[18px] shrink-0 overflow-hidden rounded-[2px] ring-1 ring-white/15"

export function GermanFlag({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 5 3" aria-hidden className={cn(FLAG, className)}>
      <rect width="5" height="1" fill="#000" />
      <rect y="1" width="5" height="1" fill="#DD0000" />
      <rect y="2" width="5" height="1" fill="#FFCE00" />
    </svg>
  )
}

export function BritishFlag({ className }: { className?: string }) {
  // clip paths need ids unique on the page – several flags can be shown at once
  const id = useId().replace(/:/g, "")
  return (
    <svg
      viewBox="0 0 60 30"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden
      className={cn(FLAG, className)}
    >
      <clipPath id={`${id}-s`}>
        <path d="M0,0 v30 h60 v-30 z" />
      </clipPath>
      <clipPath id={`${id}-t`}>
        <path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" />
      </clipPath>
      <g clipPath={`url(#${id}-s)`}>
        <path d="M0,0 v30 h60 v-30 z" fill="#012169" />
        <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" strokeWidth="6" />
        <path
          d="M0,0 L60,30 M60,0 L0,30"
          clipPath={`url(#${id}-t)`}
          stroke="#C8102E"
          strokeWidth="4"
        />
        <path d="M30,0 v30 M0,15 h60" stroke="#fff" strokeWidth="10" />
        <path d="M30,0 v30 M0,15 h60" stroke="#C8102E" strokeWidth="6" />
      </g>
    </svg>
  )
}

/** "No translation": a grey, struck-through flag. */
export function NoFlag({ className }: { className?: string }) {
  return (
    <FlagOff
      aria-hidden
      className={cn("size-4 shrink-0 text-q-icon-secondary", className)}
    />
  )
}

/** Three stripes, across ("h") or down ("v"). */
function Stripes({
  colors,
  across,
  className,
}: {
  colors: [string, string, string]
  across: boolean
  className?: string
}) {
  return (
    <svg
      viewBox="0 0 3 3"
      preserveAspectRatio="none"
      aria-hidden
      className={cn(FLAG, className)}
    >
      {colors.map((color, i) =>
        across ? (
          <rect key={i} y={i} width="3" height="1" fill={color} />
        ) : (
          <rect key={i} x={i} width="1" height="3" fill={color} />
        )
      )}
    </svg>
  )
}

/** Flags of the languages the speech models know (Vocals), simplified to stay readable at
    18 × 11 px; "auto" is a globe. */
export function LanguageFlag({
  code,
  className,
}: {
  code: string
  className?: string
}) {
  switch (code) {
    case "de":
      return <GermanFlag className={className} />
    case "en":
      return <BritishFlag className={className} />
    case "fr":
      return (
        <Stripes
          colors={["#002395", "#FFFFFF", "#ED2939"]}
          across={false}
          className={className}
        />
      )
    case "it":
      return (
        <Stripes
          colors={["#009246", "#FFFFFF", "#CE2B37"]}
          across={false}
          className={className}
        />
      )
    case "ru":
      return (
        <Stripes
          colors={["#FFFFFF", "#0039A6", "#D52B1E"]}
          across
          className={className}
        />
      )
    case "es":
      return (
        <svg
          viewBox="0 0 4 4"
          preserveAspectRatio="none"
          aria-hidden
          className={cn(FLAG, className)}
        >
          <rect width="4" height="4" fill="#AA151B" />
          <rect y="1" width="4" height="2" fill="#F1BF00" />
        </svg>
      )
    case "pt":
      return (
        <svg viewBox="0 0 5 3" aria-hidden className={cn(FLAG, className)}>
          <rect width="5" height="3" fill="#DA291C" />
          <rect width="2" height="3" fill="#046A38" />
          <circle cx="2" cy="1.5" r="0.6" fill="#FFE900" />
        </svg>
      )
    case "ja":
      return (
        <svg viewBox="0 0 30 20" aria-hidden className={cn(FLAG, className)}>
          <rect width="30" height="20" fill="#FFFFFF" />
          <circle cx="15" cy="10" r="6" fill="#BC002D" />
        </svg>
      )
    case "ko":
      return (
        <svg viewBox="0 0 30 20" aria-hidden className={cn(FLAG, className)}>
          <rect width="30" height="20" fill="#FFFFFF" />
          <path d="M9 10a6 6 0 0 1 12 0z" fill="#CD2E3A" />
          <path d="M9 10a6 6 0 0 0 12 0z" fill="#0047A0" />
        </svg>
      )
    case "zh":
      return (
        <svg viewBox="0 0 30 20" aria-hidden className={cn(FLAG, className)}>
          <rect width="30" height="20" fill="#EE1C25" />
          <path
            d="M6 3l1.2 3.6H11L8 8.8l1.1 3.6L6 10.2 2.9 12.4 4 8.8 1 6.6h3.8z"
            fill="#FFFF00"
          />
        </svg>
      )
    default:
      return (
        <Globe
          aria-hidden
          className={cn("size-4 shrink-0 text-q-icon-secondary", className)}
        />
      )
  }
}
