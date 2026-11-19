"use client"

/* eslint-disable @next/next/no-img-element -- a local picture of the studio */

import { useEffect, useState } from "react"
import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

/** pictures already let through in this page – they stay visible until the page reloads */
const freigegeben = new Set<string>()

const STIL = `
@keyframes nofab-pendel {
  0%, 100% { transform: rotate(-16deg); }
  50% { transform: rotate(16deg); }
}
@keyframes nofab-verstanden {
  0% { opacity: 0; transform: translate(-50%, -50%) scale(0.6); }
  25% { opacity: 1; transform: translate(-50%, -50%) scale(1.08); }
  40%, 80% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
  100% { opacity: 0; transform: translate(-50%, -50%) scale(1); }
}
.nofab-knopf:hover .nofab-schild, .nofab-knopf:focus-visible .nofab-schild {
  animation: nofab-pendel 1.1s ease-in-out infinite;
}
@media (prefers-reduced-motion: reduce) {
  .nofab-knopf:hover .nofab-schild { animation: none; }
}
`

/** how long „Verstanden“ shows before the picture is let through */
const VERSTANDEN_MS = 900

/**
 * „NO FAB!“ (Hendrik 19.11.2026): before a picture shows uncovered skin (die Professorin without her
 * jacket – bikini top and bare midriff), a penguin holds up a red sign over the blurred picture.
 * Hovering, the sign swings left and right; a click says „Verstanden“ in green for a moment and lets
 * the picture through (for the rest of the page's life). Nothing more is ever uncovered than the
 * Vorlage itself shows – the bikini and the trousers always stay on.
 * The penguin is a picture made with GPT Image (Codex), the sign is drawn here.
 */
export function NoFab({
  an,
  schluessel,
  klein,
  children,
}: {
  /** the picture shows uncovered skin */
  an: boolean
  /** what is let through (the picture's address) */
  schluessel: string
  /** a small tile: no text below the penguin */
  klein?: boolean
  children: ReactNode
}) {
  const [frei, setFrei] = useState(() => freigegeben.has(schluessel))
  const [verstanden, setVerstanden] = useState(false)
  // another picture: its own state
  const [fuer, setFuer] = useState(schluessel)
  if (fuer !== schluessel) {
    setFuer(schluessel)
    setFrei(freigegeben.has(schluessel))
    setVerstanden(false)
  }
  useEffect(() => {
    if (!verstanden) return
    const t = window.setTimeout(() => {
      freigegeben.add(schluessel)
      setFrei(true)
      setVerstanden(false)
    }, VERSTANDEN_MS)
    return () => clearTimeout(t)
  }, [verstanden, schluessel])

  const zu = an && !frei
  return (
    <div className="relative">
      <style>{STIL}</style>
      <div
        className={cn(
          "transition-[filter] duration-500",
          zu && "blur-xl brightness-75 saturate-50"
        )}
        aria-hidden={zu || undefined}
      >
        {children}
      </div>
      {zu ? (
        // a div, not a button: the picture often sits inside a button of its own (a Vorlage tile)
        <div
          role="button"
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation()
            e.preventDefault()
            setVerstanden(true)
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== " ") return
            e.stopPropagation()
            e.preventDefault()
            setVerstanden(true)
          }}
          title="Hier ist Haut zu sehen – klicken, um das Bild zu zeigen"
          className="nofab-knopf absolute inset-0 flex cursor-pointer flex-col items-center justify-end overflow-hidden rounded-lg pb-[6%] outline-none focus-visible:ring-2 focus-visible:ring-[#e87d0d]"
        >
          <span
            className={cn(
              "relative w-[38%] translate-x-[14%] transition-opacity duration-300",
              verstanden && "opacity-40"
            )}
            style={{ aspectRatio: "348 / 480" }}
          >
            {/* the sign on its stick: the stick ends in the raised flipper and swings around it */}
            <span
              className="absolute"
              style={{
                left: "10.5%",
                bottom: "96%",
                width: "86%",
                transform: "translateX(-50%)",
              }}
            >
              <span
                className="nofab-schild block"
                style={{ transformOrigin: "50% 100%" }}
              >
                <svg viewBox="0 0 100 132" className="block w-full">
                  <rect
                    x="46.5"
                    y="80"
                    width="7"
                    height="52"
                    rx="2"
                    fill="#9a6a3a"
                    stroke="#1d1d1f"
                    strokeWidth="2.5"
                  />
                  <circle
                    cx="50"
                    cy="44"
                    r="41"
                    fill="#e3262e"
                    stroke="#1d1d1f"
                    strokeWidth="3.5"
                  />
                  <circle
                    cx="50"
                    cy="44"
                    r="34"
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="3"
                  />
                  <text
                    x="50"
                    y="52"
                    textAnchor="middle"
                    fontFamily="Arial Black, Arial, sans-serif"
                    fontWeight={900}
                    fontSize="19"
                    textLength="60"
                    lengthAdjust="spacingAndGlyphs"
                    fill="#111111"
                  >
                    NO FAB!
                  </text>
                </svg>
              </span>
            </span>
            <img
              src="/studio/pinguin-no-fab.png"
              alt="Pinguin mit Schild „NO FAB!“"
              draggable={false}
              className="relative block size-full object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.45)]"
            />
          </span>
          {klein ? null : (
            <span className="mt-1.5 rounded-full bg-black/60 px-2.5 py-0.5 text-[11px] text-white/85">
              Klicken zum Zeigen
            </span>
          )}
          {verstanden ? (
            <span
              className="absolute top-1/2 left-1/2 rounded-full bg-emerald-500 px-4 py-1.5 text-[14px] font-bold whitespace-nowrap text-white shadow-[0_0_20px_rgba(16,185,129,0.6)]"
              style={{
                animation: `nofab-verstanden ${VERSTANDEN_MS}ms ease-out forwards`,
              }}
            >
              ✓ Verstanden
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
