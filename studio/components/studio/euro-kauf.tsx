"use client"

import { useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { KAUF_STANDARD, useEuroAnzeige } from "@/generation/stores/euro-anzeige"
import { credits } from "@/lib/studio/vivix-preise"

/** „1.234,5“ / „30“ / „0,5“ → Zahl (NaN, wenn es keine ist) */
function zahl(text: string): number {
  return Number(text.trim().replace(/\./g, "").replace(",", "."))
}

/**
 * Neben „In Euro“ (Vivix-Cloud, Hendrik 09.12.2026): was der letzte Credit-Kauf gekostet hat, z. B. „30 € =
 * 27.550 Credits“. Ein Klick öffnet die Einstellung; daraus rechnet die Galerie die Euro-Preise der Videos.
 */
export function EuroKaufKnopf() {
  const kaufEuro = useEuroAnzeige((state) => state.kaufEuro)
  const kaufCredits = useEuroAnzeige((state) => state.kaufCredits)
  const setKauf = useEuroAnzeige((state) => state.setKauf)
  const [offen, setOffen] = useState(false)
  const [euro, setEuro] = useState("")
  const [anzahl, setAnzahl] = useState("")

  const oeffnen = () => {
    setEuro(String(kaufEuro).replace(".", ","))
    setAnzahl(credits(kaufCredits))
    setOffen(true)
  }
  const e = zahl(euro)
  const c = zahl(anzahl)
  const gueltig = e > 0 && c > 0
  const speichern = (ereignis: FormEvent) => {
    ereignis.preventDefault()
    if (!gueltig) return
    setKauf(e, c)
    setOffen(false)
  }

  return (
    <>
      <button
        type="button"
        onClick={oeffnen}
        title="Was der letzte Credit-Kauf gekostet hat – daraus rechnet die Galerie die Euro-Preise. Klicken zum Ändern."
        className="h-8 rounded-full border border-white/10 px-3 text-xs text-q-text-secondary tabular-nums transition-colors hover:border-white/30 hover:text-foreground"
      >
        {credits(kaufEuro)} € = {credits(kaufCredits)} Credits
      </button>
      <Dialog open={offen} onOpenChange={setOffen}>
        <DialogContent size="sm">
          <form onSubmit={speichern} className="contents">
            <DialogHeader>
              <DialogTitle>Was haben die Credits gekostet?</DialogTitle>
            </DialogHeader>
            <DialogBody>
              <div className="flex flex-col gap-3 text-sm">
                <p className="text-muted-foreground">
                  Trag ein, was du beim letzten Kauf bezahlt hast und wie viele
                  Credits du dafür bekommen hast – W und A zusammen, auch die
                  geschenkten. Daraus rechnet die Galerie, was jedes Video
                  ungefähr in Euro gekostet hat.
                </p>
                <label className="flex items-center gap-3">
                  <span className="w-28 shrink-0">Bezahlt (€)</span>
                  <Input
                    inputMode="decimal"
                    autoFocus
                    value={euro}
                    onChange={(ereignis) => setEuro(ereignis.target.value)}
                  />
                </label>
                <label className="flex items-center gap-3">
                  <span className="w-28 shrink-0">Credits dafür</span>
                  <Input
                    inputMode="decimal"
                    value={anzahl}
                    onChange={(ereignis) => setAnzahl(ereignis.target.value)}
                  />
                </label>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {gueltig
                    ? `= ${(e / c * 1000).toLocaleString("de-DE", { maximumFractionDigits: 2 })} € je 1.000 Credits`
                    : "Bitte zwei Zahlen größer als 0 eintragen."}
                </p>
              </div>
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setEuro(String(KAUF_STANDARD.euro))
                  setAnzahl(credits(KAUF_STANDARD.credits))
                }}
              >
                Erster Kauf (30 €)
              </Button>
              <Button type="submit" disabled={!gueltig}>
                Speichern
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
