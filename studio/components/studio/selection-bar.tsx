"use client"

import { useEffect, useState } from "react"
import {
  Check,
  Download,
  FolderOpen,
  SquareCheckBig,
  Trash2,
  X,
} from "lucide-react"

import { cn } from "@/lib/utils"

import { MarchingBorder } from "./marching-border"

/** "Mehrere auswählen" right of a page's title (Vocals, 3D) – the big tick like in Bild. */
export function SelectToggle({
  onClick,
  title = "Mehrere auswählen – zum Löschen, Herunterladen oder Öffnen im Ordner",
}: {
  onClick: () => void
  title?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label="Mehrere auswählen"
      className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
    >
      <SquareCheckBig className="size-6" strokeWidth={1.75} />
    </button>
  )
}

/** While picking: a green, moving dashed frame with how many are picked and what to do with
    them – like the picking bar of Bild. Delete asks once more; Esc or the green X ends it. */
export function SelectionBar({
  count,
  hint,
  onFolder,
  onDownload,
  onDelete,
  onClose,
}: {
  count: number
  /** with nothing picked yet, e.g. "Aufnahmen anklicken zum Auswählen" */
  hint: string
  onFolder?: () => void
  onDownload: () => void
  onDelete: () => void
  onClose: () => void
}) {
  const [confirm, setConfirm] = useState(false)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])
  useEffect(() => {
    if (!confirm) return
    const timer = window.setTimeout(() => setConfirm(false), 3000)
    return () => window.clearTimeout(timer)
  }, [confirm])
  const round =
    "flex size-7 items-center justify-center rounded-full text-primary hover:bg-primary/15"
  return (
    <div className="relative flex shrink-0 items-center gap-1 rounded-full py-1 pr-1 pl-3.5 text-xs">
      <MarchingBorder active radius={18} />
      <span className="mr-1.5 font-medium text-primary tabular-nums">
        {count ? `${count} ausgewählt` : hint}
      </span>
      {count ? (
        <>
          {onFolder ? (
            <button
              type="button"
              onClick={onFolder}
              title="Im Ordner zeigen"
              aria-label="Im Ordner zeigen"
              className={round}
            >
              <FolderOpen className="size-4" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={onDownload}
            title="Ausgewählte herunterladen"
            aria-label="Ausgewählte herunterladen"
            className={round}
          >
            <Download className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (!confirm) return setConfirm(true)
              setConfirm(false)
              onDelete()
            }}
            title="Ausgewählte löschen (in den Papierkorb)"
            className={cn(
              "flex h-7 items-center gap-1.5 rounded-full px-2.5 font-medium transition-colors",
              confirm
                ? "bg-red-500 text-black"
                : "text-red-400 hover:bg-red-500 hover:text-black"
            )}
          >
            <Trash2 className="size-4" />
            {confirm ? `Wirklich ${count} löschen?` : "Löschen"}
          </button>
        </>
      ) : null}
      <button
        type="button"
        onClick={onClose}
        title="Auswahl beenden (Esc)"
        aria-label="Auswahl beenden"
        // red: this ends the picking
        className="flex size-7 items-center justify-center rounded-full text-red-400 hover:bg-red-500 hover:text-black"
      >
        <X className="size-4" strokeWidth={2.5} />
      </button>
    </div>
  )
}

/** The tick on a row while picking: in place of the row's own buttons. */
export function SelectMark({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-lg border-2 transition-colors",
        on
          ? "border-primary bg-primary text-black"
          : "border-white/30 text-transparent"
      )}
    >
      <Check className="size-4" strokeWidth={3} />
    </span>
  )
}
