/* eslint-disable @next/next/no-img-element -- own pictures (data URLs) and the static SVG logos */
"use client"

import { useRef, type ReactNode } from "react"
import { ImageIcon, Pencil, RotateCcw, Upload } from "lucide-react"
import type { LucideIcon } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { MODELS, type ModelEntry, type Surface } from "@/generation/catalog"
import {
  AREA_GLYPHS,
  BRAND_ICONS,
  PICTURE_RULES,
  areaGlyph,
  modelPicture,
  squarePicture,
  useModelPicture,
  useStudioSymbols,
} from "@/lib/studio/studio-symbole"
import { cn } from "@/lib/utils"

import { IconTile, type IconTileGradient } from "./icon-tile"

/**
 * Own symbols in the Speichereinstellungen (Hendrik 19.11.2026): an area's tile shows a pencil under
 * the mouse and opens the glyphs to choose from; under „Modell-Wasserzeichen“ every model gets its
 * picture – a brand logo or an own one.
 */

const GRID_ITEM =
  "flex size-9 min-h-0! items-center justify-center p-0! rounded-lg"

/** An area's tile: a click opens the glyphs (its colour stays). */
export function AreaSymbolButton({
  art,
  title,
  usual,
  gradient,
  outline,
  onError,
}: {
  art: string
  title: string
  usual: LucideIcon
  gradient: IconTileGradient
  outline?: boolean
  onError: (message: string | null) => void
}) {
  const chosen = useStudioSymbols((state) => state.bereiche[art])
  const setArea = useStudioSymbols((state) => state.setArea)
  const pick = (name: string | null) => {
    onError(null)
    setArea(art, name).catch((caught: unknown) =>
      onError(caught instanceof Error ? caught.message : String(caught))
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Symbol für ${title} ändern`}
        title="Symbol ändern"
        className="group/symbol relative shrink-0 rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <IconTile
          as={areaGlyph(chosen, usual)}
          gradient={gradient}
          outline={outline}
          className="size-8 rounded-lg [&>svg]:size-4"
        />
        <span
          aria-hidden
          className="absolute -right-1.5 -bottom-1.5 flex size-4 items-center justify-center rounded-full bg-white text-black opacity-0 shadow transition-opacity group-hover/symbol:opacity-100 group-focus-visible/symbol:opacity-100 group-data-[popup-open]/symbol:opacity-100"
        >
          <Pencil className="size-2.5" />
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[17rem] p-2">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Symbol für {title}</DropdownMenuLabel>
          <div className="grid grid-cols-6 gap-1 p-1">
            {Object.entries(AREA_GLYPHS).map(([name, spec]) => (
              <DropdownMenuItem
                key={name}
                aria-label={spec.label}
                title={spec.label}
                onClick={() => pick(name)}
                className={cn(
                  GRID_ITEM,
                  chosen === name && "ring-2 ring-primary"
                )}
              >
                <IconTile
                  as={spec.icon}
                  gradient={gradient}
                  outline={outline}
                />
              </DropdownMenuItem>
            ))}
          </div>
        </DropdownMenuGroup>
        {chosen ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => pick(null)}>
              <RotateCcw /> Wieder das übliche Symbol
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A model's picture as a small square: a brand logo white on dark, an own picture as it is. */
export function ModelPictureTile({
  picture,
  className,
}: {
  picture: { src: string; brand: boolean } | undefined
  className?: string
}) {
  if (!picture)
    return (
      <span
        aria-hidden
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-md bg-white/5 text-q-text-tertiary",
          className
        )}
      >
        <ImageIcon className="size-3.5" />
      </span>
    )
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-md",
        picture.brand && "bg-white/5 p-1",
        className
      )}
    >
      <img
        src={picture.src}
        alt=""
        className={cn(
          "size-full object-contain",
          picture.brand && "brightness-0 invert"
        )}
      />
    </span>
  )
}

/** A model's own picture, or its brand logo – for the model list in the prompt box; without
    either, the fallback (what the model makes). */
export function ModelIcon({
  model,
  fallback = null,
}: {
  model: ModelEntry
  fallback?: ReactNode
}) {
  const picture = useModelPicture(model.id, model.icon)
  if (!picture) return fallback
  return (
    <img
      src={picture.src}
      alt=""
      className={cn(
        picture.brand ? "brightness-0 invert" : "rounded-[3px] object-cover"
      )}
    />
  )
}

const SURFACE_TITLES: Record<Surface, string> = {
  image: "Bild",
  video: "Video",
  code: "Code",
}

/** „Modell-Wasserzeichen“ opened: every model with its picture – a click on „Ändern“ offers the
    brand logos, an own picture and the way back to the usual one. */
export function ModelPictures({
  onError,
}: {
  onError: (message: string | null) => void
}) {
  const modelle = useStudioSymbols((state) => state.modelle)
  const setModel = useStudioSymbols((state) => state.setModel)
  const file = useRef<HTMLInputElement>(null)
  // which model the file dialog is for (the menu is closed by the time a file is picked)
  const target = useRef<string | null>(null)
  const models = MODELS.filter((model) => !model.hidden && !model.tool)
  const change = (id: string, picture: string | null) => {
    onError(null)
    setModel(id, picture).catch((caught: unknown) =>
      onError(caught instanceof Error ? caught.message : String(caught))
    )
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-q-text-tertiary">
        Jedes Modell hat ein Bild – im Modell-Menü beim Erzeugen und auf den
        Kacheln, wenn das Wasserzeichen an ist. Eigenes Bild: {PICTURE_RULES}
      </p>
      {(Object.keys(SURFACE_TITLES) as Surface[]).map((surface) => {
        const group = models.filter((model) => model.surface === surface)
        if (!group.length) return null
        return (
          <div key={surface} className="flex flex-col gap-0.5">
            <span className="px-2 pb-1 text-q-caption-sm-medium text-q-text-secondary">
              {SURFACE_TITLES[surface]}
            </span>
            {group.map((model) => {
              const chosen = modelle[model.id]
              const own = chosen?.startsWith("data:image/png")
              return (
                <div
                  key={model.id}
                  className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-white/[0.03]"
                >
                  <ModelPictureTile
                    picture={modelPicture(chosen, model.icon)}
                  />
                  <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                    {model.label}
                  </span>
                  {chosen ? (
                    <span className="shrink-0 text-[11px] text-primary">
                      {own ? "eigenes Bild" : "geändert"}
                    </span>
                  ) : null}
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      aria-label={`Bild für ${model.label} ändern`}
                      className="shrink-0 rounded-full border border-white/10 px-3 py-1 text-xs text-q-text-secondary hover:bg-white/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[popup-open]:bg-white/5 data-[popup-open]:text-foreground"
                    >
                      Ändern
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-[16rem] p-2">
                      <DropdownMenuGroup>
                        <DropdownMenuLabel>
                          Bild für {model.label}
                        </DropdownMenuLabel>
                        <div className="grid grid-cols-5 gap-1 p-1">
                          {Object.entries(BRAND_ICONS).map(([name, label]) => (
                            <DropdownMenuItem
                              key={name}
                              aria-label={label}
                              title={label}
                              onClick={() => change(model.id, name)}
                              className={cn(
                                GRID_ITEM,
                                "bg-white/5",
                                (chosen ?? model.icon) === name &&
                                  "ring-2 ring-primary"
                              )}
                            >
                              <img
                                src={`/model-icons/${name}.svg`}
                                alt=""
                                className="size-5 brightness-0 invert"
                              />
                            </DropdownMenuItem>
                          ))}
                        </div>
                      </DropdownMenuGroup>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => {
                          target.current = model.id
                          file.current?.click()
                        }}
                      >
                        <Upload /> Eigenes Bild hochladen …
                      </DropdownMenuItem>
                      {chosen ? (
                        <DropdownMenuItem
                          onClick={() => change(model.id, null)}
                        >
                          <RotateCcw /> Wieder das übliche Bild
                        </DropdownMenuItem>
                      ) : null}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )
            })}
          </div>
        )
      })}
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        className="hidden"
        onChange={async (event) => {
          const picked = event.target.files?.[0]
          event.target.value = ""
          const id = target.current
          target.current = null
          if (!picked || !id) return
          try {
            change(id, await squarePicture(picked))
          } catch (caught) {
            onError(caught instanceof Error ? caught.message : String(caught))
          }
        }}
      />
    </div>
  )
}
