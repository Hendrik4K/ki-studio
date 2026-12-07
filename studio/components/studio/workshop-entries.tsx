/* eslint-disable @next/next/no-img-element */
"use client"

import { useRef, useState } from "react"
import type { ComponentProps, FormEvent } from "react"
import {
  Aperture,
  ArrowDownUp,
  Brush,
  Frame,
  ZoomIn,
  Camera,
  Crown,
  Footprints,
  Gem,
  Glasses,
  IdCard,
  Layers,
  Palette,
  Plus,
  Ribbon,
  Ruler,
  Scissors,
  Shirt,
  ShoppingBag,
  Sparkles,
  Spool,
  Sun,
  Upload,
  User,
  WandSparkles,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"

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
import {
  FLOWS,
  type FlowPreset,
  type WorkshopEntry,
} from "@/lib/studio/fashion-flow"
import { cn } from "@/lib/utils"

import { IconTile, type IconTileGradient } from "./icon-tile"

/**
 * The workflows under the Fashion-Werkstatt in the sidebar: their icons, the grey "+" below them
 * and the dialog that makes a new one (name, recipe, icon – one of these or an own picture).
 */

export const ENTRY_ICONS: Record<
  string,
  { icon: LucideIcon; gradient: IconTileGradient; label: string }
> = {
  ruler: { icon: Ruler, gradient: "orange", label: "Maßband" },
  shirt: { icon: Shirt, gradient: "purple", label: "Shirt" },
  camera: { icon: Camera, gradient: "teal", label: "Kamera" },
  scissors: { icon: Scissors, gradient: "red", label: "Schere" },
  spool: { icon: Spool, gradient: "amber", label: "Garnrolle" },
  ribbon: { icon: Ribbon, gradient: "pink", label: "Schleife" },
  bag: { icon: ShoppingBag, gradient: "indigo", label: "Einkaufstasche" },
  gem: { icon: Gem, gradient: "blue", label: "Schmuck" },
  crown: { icon: Crown, gradient: "amber", label: "Krone" },
  glasses: { icon: Glasses, gradient: "teal", label: "Brille" },
  shoes: { icon: Footprints, gradient: "orange", label: "Schuhe" },
  user: { icon: User, gradient: "blue", label: "Person" },
  palette: { icon: Palette, gradient: "pink", label: "Farben" },
  brush: { icon: Brush, gradient: "purple", label: "Pinsel" },
  layers: { icon: Layers, gradient: "indigo", label: "Ebenen" },
  // „Charakter-Sheet“: dasselbe Zeichen wie das Werkzeug in der Werkzeugleiste (TOOL_ICONS)
  idcard: { icon: IdCard, gradient: "indigo", label: "Ausweis" },
  sun: { icon: Sun, gradient: "amber", label: "Licht" },
  sparkles: { icon: Sparkles, gradient: "green", label: "Funkeln" },
  wand: { icon: WandSparkles, gradient: "green", label: "Zauberstab" },
  // the professor's teaching studios
  zoom: { icon: ZoomIn, gradient: "blue", label: "Brennweite" },
  frame: { icon: Frame, gradient: "teal", label: "Bildausschnitt" },
  aperture: { icon: Aperture, gradient: "purple", label: "Blende" },
  angle: { icon: ArrowDownUp, gradient: "orange", label: "Kamerahöhe" },
}

const isPicture = (icon: string) => icon.startsWith("data:image/")

/** An entry's 24px tile: its glyph on its colour, or its own picture. */
export function EntryIcon({
  icon,
  className,
}: {
  icon: string
  className?: string
}) {
  if (isPicture(icon))
    return (
      <img
        src={icon}
        alt=""
        className={cn(
          "size-6 shrink-0 rounded-md border border-white/10 object-cover",
          className
        )}
      />
    )
  const spec = ENTRY_ICONS[icon] ?? ENTRY_ICONS.sparkles!
  return (
    <IconTile as={spec.icon} gradient={spec.gradient} className={className} />
  )
}

/** An uploaded picture, cut to a 96px square – small enough to live in the browser's storage. */
async function squareIcon(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 96
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Kein Zeichenbereich")
  ctx.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    96,
    96
  )
  return canvas.toDataURL("image/png")
}

/** The grey "+" under the entries, in the shape of a row; it lights up white under the mouse. */
export function AddEntryButton({
  collapsed,
  label = "Neuen Ablauf anlegen",
  title = "Neuen Ablauf anlegen – Name und Symbol wählen",
  className,
  ...rest
}: {
  collapsed: boolean
  label?: string
} & Omit<ComponentProps<"button">, "children">) {
  // „rest“: onClick – or what a dialog trigger hands over (Projekte › Plus opens „Neues Projekt“)
  return (
    <button
      type="button"
      {...rest}
      aria-label={label}
      title={title}
      className={cn(
        "group/add flex h-9 items-center justify-center rounded-lg border border-dashed border-white/15 text-white/30 transition-[color,border-color,box-shadow,background-color] duration-200",
        "hover:border-white/80 hover:bg-white/[0.04] hover:text-white hover:shadow-[0_0_14px_0_rgba(255,255,255,0.28)]",
        "focus-visible:border-white/80 focus-visible:text-white focus-visible:outline-none",
        collapsed ? "mx-auto w-9" : "w-full",
        className
      )}
    >
      <Plus className="size-4" />
    </button>
  )
}

/** "Neuer Ablauf": name, what it starts with (empty or a recipe) and its icon. */
export function AddEntryDialog({
  open,
  onOpenChange,
  onCreate,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreate: (entry: Omit<WorkshopEntry, "id">) => void
}) {
  const [title, setTitle] = useState("")
  const [preset, setPreset] = useState<FlowPreset | undefined>(undefined)
  const [icon, setIcon] = useState("sparkles")
  const [uploadError, setUploadError] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  // every opening starts empty
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setTitle("")
      setPreset(undefined)
      setIcon("sparkles")
      setUploadError(null)
    }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim()) return
    onCreate({ title: title.trim(), icon, preset })
    onOpenChange(false)
  }
  const pill = (active: boolean) =>
    cn(
      "rounded-full border px-3 py-1.5 text-q-body-sm-medium transition-colors",
      active
        ? "border-primary/70 bg-primary/15 text-foreground"
        : "border-white/10 text-q-text-secondary hover:border-white/30 hover:text-foreground"
    )
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>Neuer Ablauf</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <div className="flex flex-col gap-4">
              <Input
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Name des Ablaufs"
                aria-label="Name des Ablaufs"
                maxLength={60}
              />
              <div className="flex flex-col gap-2">
                <span className="text-q-caption-sm-medium text-q-text-secondary">
                  Beginnt mit
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    aria-pressed={!preset}
                    onClick={() => setPreset(undefined)}
                    className={pill(!preset)}
                  >
                    Leere Fläche
                  </button>
                  {FLOWS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={preset === f.id}
                      title={f.hint}
                      onClick={() => setPreset(f.id)}
                      className={pill(preset === f.id)}
                    >
                      {f.title}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <span className="text-q-caption-sm-medium text-q-text-secondary">
                  Symbol
                </span>
                <div className="grid grid-cols-10 gap-1.5">
                  {Object.entries(ENTRY_ICONS).map(([key, spec]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={icon === key}
                      aria-label={spec.label}
                      title={spec.label}
                      onClick={() => setIcon(key)}
                      className={cn(
                        "flex size-8 items-center justify-center rounded-lg border transition-colors",
                        icon === key
                          ? "border-primary bg-primary/10"
                          : "border-transparent hover:border-white/25"
                      )}
                    >
                      <EntryIcon icon={key} />
                    </button>
                  ))}
                  <button
                    type="button"
                    aria-pressed={isPicture(icon)}
                    aria-label="Eigenes Bild hochladen"
                    title="Eigenes Bild hochladen"
                    onClick={() => file.current?.click()}
                    className={cn(
                      "flex size-8 items-center justify-center rounded-lg border transition-colors",
                      isPicture(icon)
                        ? "border-primary bg-primary/10"
                        : "border-dashed border-white/25 text-q-text-secondary hover:border-white/60 hover:text-foreground"
                    )}
                  >
                    {isPicture(icon) ? (
                      <EntryIcon icon={icon} />
                    ) : (
                      <Upload className="size-4" />
                    )}
                  </button>
                </div>
                <input
                  ref={file}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (event) => {
                    const picked = event.target.files?.[0]
                    event.target.value = ""
                    if (!picked) return
                    try {
                      setIcon(await squareIcon(picked))
                      setUploadError(null)
                    } catch {
                      setUploadError("Dieses Bild lässt sich nicht lesen.")
                    }
                  }}
                />
                {uploadError ? (
                  <span className="text-q-caption-sm-regular text-red-300">
                    {uploadError}
                  </span>
                ) : null}
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Abbrechen
            </Button>
            <Button type="submit" disabled={!title.trim()}>
              Anlegen
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
