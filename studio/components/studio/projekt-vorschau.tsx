/* eslint-disable @next/next/no-img-element */
"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { FolderOpen, X } from "lucide-react"

import { Fsk18Ergebnis } from "./fsk18"

/**
 * Hendrik 08.12.2026: a click on a project's picture first shows its finished comparison sheet
 * („00 Vergleich.jpg“, else its cover) big in the window – under it a big „Ordner öffnen“. So one
 * sees what is inside before the file manager opens. A click beside the picture, the X or Esc closes
 * (like the lightbox of KI-Vergleiche); the X lights up whenever a click would close.
 */
export function ProjektVorschau({
  url,
  titel,
  oeffnen,
  schliessen,
}: {
  url: string
  titel: string
  oeffnen: () => void
  schliessen: () => void
}) {
  const [ueberInhalt, setUeberInhalt] = useState(false)

  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      // Hendrik 08.12.2026: Backspace goes back like Esc
      if (e.key === "Escape" || e.key === "Backspace") {
        e.preventDefault()
        schliessen()
      }
    }
    window.addEventListener("keydown", taste)
    const vorher = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      window.removeEventListener("keydown", taste)
      document.body.style.overflow = vorher
    }
  }, [schliessen])

  const drinnen = {
    onClick: (e: React.MouseEvent) => e.stopPropagation(),
    onMouseEnter: () => setUeberInhalt(true),
    onMouseLeave: () => setUeberInhalt(false),
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={titel}
      onClick={schliessen}
      className="fixed inset-0 z-[200] flex cursor-pointer flex-col items-center justify-center gap-4 bg-black/90 p-6"
    >
      <div {...drinnen} className="min-h-0 cursor-default">
        <Fsk18Ergebnis>
          <img
            src={url}
            alt={titel}
            draggable={false}
            className="max-h-[calc(100vh-9rem)] max-w-[calc(100vw-3rem)] rounded-lg object-contain"
          />
        </Fsk18Ergebnis>
      </div>
      <button
        type="button"
        {...drinnen}
        onClick={(e) => {
          e.stopPropagation()
          oeffnen()
          schliessen()
        }}
        className="flex h-14 shrink-0 cursor-pointer items-center gap-3 rounded-xl bg-primary px-8 text-xl font-bold text-black shadow-[0_0_18px_color-mix(in_oklab,var(--primary)_45%,transparent)] transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
      >
        <FolderOpen className="size-7" strokeWidth={2.25} />
        Ordner öffnen
      </button>
      <span className="pointer-events-none fixed top-4 left-4 max-w-[70vw] truncate rounded-md bg-black/60 px-2.5 py-1 text-q-body-sm-medium text-white/90">
        {titel}
      </span>
      <button
        type="button"
        aria-label="Schließen"
        onClick={schliessen}
        className={`fixed top-4 right-4 flex size-10 items-center justify-center rounded-lg border-2 transition-colors ${
          ueberInhalt
            ? "border-red-500 bg-transparent text-red-500"
            : "border-black bg-red-500 text-black"
        }`}
      >
        <X className="size-6" strokeWidth={2.5} />
      </button>
    </div>,
    document.body
  )
}
