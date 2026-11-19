"use client"

import { useState } from "react"
import { Check, Pencil, RotateCcw } from "lucide-react"

import { usePosenNamen } from "@/lib/studio/posen-namen"
import { cn } from "@/lib/utils"

/**
 * Der Name einer DAZ-Pose über ihrem großen Bild, dahinter ein Stift (Hendrik 19.11.2026). Ein Klick auf
 * den Stift öffnet die Eingabe: links am Rand „Zurücksetzen“ (wieder der Name der Datei, die Eingabe
 * schließt sich), rechts der grüne Haken zum Bestätigen (auch Enter); Esc schließt ohne Änderung. Der
 * Name gilt danach überall – in der Bibliothek und in allen Abläufen; die Datei bleibt, wie sie ist.
 * L oder R steht hier nicht: das zeigt die kleine Kachel.
 */
export function PoseName({
  pose,
  leer,
  className,
}: {
  pose: { name: string; schluessel?: string; urname?: string } | null
  /** shown without a pose */
  leer: string
  className?: string
}) {
  const setzen = usePosenNamen((s) => s.setzen)
  const eigene = usePosenNamen((s) => s.namen)
  const [entwurf, setEntwurf] = useState<string | null>(null)
  const [fehler, setFehler] = useState(false)
  const name = pose ? pose.name.replace(/ gespiegelt$/, "") : leer
  const schluessel = pose?.schluessel
  // another pose under the mouse: the input closes
  const [fuer, setFuer] = useState(schluessel)
  if (fuer !== schluessel) {
    setFuer(schluessel)
    setEntwurf(null)
    setFehler(false)
  }

  const speichern = async (neu: string) => {
    if (!schluessel) return
    const ok = await setzen(schluessel, neu)
    setFehler(!ok)
    if (ok) setEntwurf(null)
  }

  if (entwurf === null || !schluessel)
    return (
      <div
        className={cn(
          "flex min-w-0 items-center justify-center gap-1.5",
          className
        )}
      >
        <span className="truncate text-[15px] font-bold text-foreground">
          {name}
        </span>
        {schluessel ? (
          <button
            type="button"
            onClick={() => setEntwurf(name)}
            title={
              eigene[schluessel]
                ? `Umbenennen (Datei: „${pose?.urname ?? name}“)`
                : "Umbenennen"
            }
            aria-label={`Pose „${name}“ umbenennen`}
            className="flex size-6 shrink-0 items-center justify-center rounded-md text-q-text-secondary transition-colors hover:bg-white/10 hover:text-foreground"
          >
            <Pencil className="size-3.5" />
          </button>
        ) : null}
      </div>
    )

  return (
    <form
      className={cn("flex w-full min-w-0 items-center gap-1.5", className)}
      onSubmit={(event) => {
        event.preventDefault()
        void speichern(entwurf)
      }}
    >
      <button
        type="button"
        onClick={() => void speichern("")}
        title={`Zurücksetzen auf den Namen der Datei: „${pose?.urname ?? name}“`}
        aria-label="Name zurücksetzen und schließen"
        className="flex size-8 shrink-0 items-center justify-center rounded-md text-q-text-secondary transition-colors hover:bg-white/10 hover:text-foreground"
      >
        <RotateCcw className="size-4" />
      </button>
      <input
        autoFocus
        value={entwurf}
        maxLength={40}
        aria-label="Neuer Name der Pose"
        placeholder={pose?.urname}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => {
          setEntwurf(event.target.value)
          setFehler(false)
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault()
            setEntwurf(null)
            setFehler(false)
          }
        }}
        className={cn(
          "h-8 min-w-0 flex-1 rounded-md border bg-black/40 px-2 text-center text-[14px] font-bold text-foreground outline-none",
          fehler ? "border-red-400" : "border-white/15 focus:border-white/40"
        )}
        title={fehler ? "Speichern hat nicht geklappt" : undefined}
      />
      <button
        type="submit"
        title="Namen übernehmen"
        aria-label="Namen übernehmen"
        className="flex size-8 shrink-0 items-center justify-center rounded-md bg-emerald-500 text-black transition-colors hover:bg-emerald-400"
      >
        <Check className="size-4" strokeWidth={3} />
      </button>
    </form>
  )
}
