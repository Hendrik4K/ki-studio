"use client"

import type { ReactNode } from "react"

import { JustifiedGallery } from "./gallery/justified-gallery"
import type { GalleryItem } from "./gallery/gallery-types"
import type { ScreenEmptyStateContent } from "./screen-empty-state"

/**
 * UserGenerations — THE component for any browsable feed of the current user's
 * own generations. Everything the feed needs (virtualized justified gallery,
 * hover actions, the detail lightbox, generating/failed tiles, density control,
 * infinite scroll) lives inside; screens render this, never the gallery folder.
 */
export interface UserGenerationsProps {
  items: GalleryItem[]
  title?: ReactNode
  emptyState: ScreenEmptyStateContent
  hasMore?: boolean
  loadingMore?: boolean
  onLoadMore?: () => void | Promise<unknown>
  onDelete?: (item: GalleryItem) => void
  /** Room at the end of the feed for a dock floating over it. */
  bottomInset?: number
  /** Content above the tiles that scrolls with them (a tool's drop fields). */
  lead?: ReactNode
  /** Picking instead of viewing (Bild bearbeiten); see JustifiedGallery. */
  pick?: {
    selected?: string
    onPick: (item: GalleryItem) => void
    leading: ReactNode
  }
  /** Laid over the visible feed, e.g. the edit window. */
  overlay?: ReactNode
  /** Stops a generation that is still running or waiting. */
  onCancel?: (item: GalleryItem) => void
  /** "Settings übernehmen": a result's model, prompt and settings back into the dock */
  onReuse?: (item: GalleryItem) => void
  /** the tool or model the feed belongs to: switching it ends picking several */
  scope?: string
  /** goes up each time the current tab is clicked again: the feed rolls back to the top */
  toTop?: number
  /** a switch beside picking several: only what this tab generated, not the tools' results */
  onlyMade?: {
    on: boolean
    onToggle: () => void
    label: string
    title: string
  }
  /** weitere Schalter links von „Nur erzeugte …“ (Wasserzeichen, bei Vivix „In Euro“) */
  schalter?: {
    on: boolean
    onToggle: () => void
    label: string
    title: string
    extra?: ReactNode
  }[]
  /** Modell-Vorschau aus dem Modell-Menü: die Bilder eines Modells, solange die Maus auf seinem Fächer liegt */
  vorschau?: { key: string; titel: ReactNode; items: GalleryItem[] } | null
  /** rechts neben der Überschrift, z. B. „Alle / Bilder / Videos“ und die Modelle (Alle Generationen) */
  filter?: ReactNode
}

export function UserGenerations(props: UserGenerationsProps) {
  return <JustifiedGallery grouped={false} {...props} />
}
