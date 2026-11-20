"use client"

import { useEffect, useRef, useState } from "react"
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
  const feld = useRef<HTMLInputElement>(null)
  const offen = entwurf !== null
  // focus without scrolling: autoFocus would move the whole canvas so the field is in view – that was
  // the jump (Hendrik 19.11.2026)
  useEffect(() => {
    if (offen) feld.current?.focus({ preventScroll: true })
  }, [offen])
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

  // Both states are built alike (Hendrik 19.11.2026): a slot left, the name in the middle, a slot
  // right – all 32 px high. So the click on the pencil only lets the field appear around the name:
  // the text stays exactly where it was, nothing jumps.
  const reihe = cn(
    "grid h-8 w-full min-w-0 grid-cols-[2rem_minmax(0,1fr)_2rem] items-center gap-1.5",
    className
  )
  const schrift = "text-[15px] font-bold leading-none text-foreground"

  if (entwurf === null || !schluessel)
    return (
      <div className={reihe}>
        <span />
        <div className="flex min-w-0 justify-center">
          {/* the pencil hangs right beside the name, so the name itself stays centred */}
          <div className="relative min-w-0 max-w-full">
            <span className={cn("block truncate", schrift)}>{name}</span>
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
                className="absolute top-1/2 left-full ml-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-q-text-secondary transition-colors hover:bg-white/10 hover:text-foreground"
              >
                <Pencil className="size-3.5" />
              </button>
            ) : null}
          </div>
        </div>
        <span />
      </div>
    )

  return (
    <form
      className={reihe}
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
        className="flex size-8 animate-in items-center justify-center rounded-md text-q-text-secondary transition-colors fade-in-0 duration-200 hover:bg-white/10 hover:text-foreground"
      >
        <RotateCcw className="size-4" />
      </button>
      <input
        ref={feld}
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
          "h-8 w-full min-w-0 animate-in rounded-md border bg-black/40 px-2 text-center outline-none fade-in-0 duration-200",
          schrift,
          fehler ? "border-red-400" : "border-white/15 focus:border-white/40"
        )}
        title={fehler ? "Speichern hat nicht geklappt" : undefined}
      />
      <button
        type="submit"
        title="Namen übernehmen"
        aria-label="Namen übernehmen"
        className="flex size-8 animate-in items-center justify-center rounded-md bg-emerald-500 text-black transition-colors fade-in-0 zoom-in-90 duration-200 hover:bg-emerald-400"
      >
        <Check className="size-4" strokeWidth={3} />
      </button>
    </form>
  )
}
