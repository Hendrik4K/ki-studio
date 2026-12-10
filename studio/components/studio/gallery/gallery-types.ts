/** Data model for the justified-masonry feed. width/height only need the right ratio. */
export type MediaKind = "image" | "video" | "code"
export type ItemStatus = "ready" | "generating" | "failed"

export interface GalleryItem {
  id: string
  /** Run this item belongs to (one video, or one of N images). */
  runId: string
  projectId?: string
  createdAt: number
  kind: MediaKind
  status: ItemStatus
  /** Still for images; poster (may be empty) for video. */
  src: string
  videoSrc?: string
  width: number
  height: number
  failureLabel?: string
  prompt: string
  alt: string
  modelLabel: string
  /** the catalog id of the model that made it – its picture in the watermark */
  modelId?: string
  settings: Record<string, unknown>
  /** Image/video tool that made it ("freistellen", "bearbeiten" …); unset for generators. */
  tool?: string
  /** made by a Fashion-Werkstatt workflow: its name and icon (instead of the tool's) */
  werkstatt?: { titel: string; icon: string }
  /** Path of the saved file under Ergebnisse, when the bridge reported one. */
  location?: string
  /** rote Fahne: „Nicht weitergeben/veröffentlichen – Lizenz: …“ (eingeschränktes Modell) */
  lizenz?: string
  groupId: string
  groupLabel: string
}

/** How near a tile is to the viewport — drives eager vs lazy loading. */
export type LoadTier = "full" | "near" | "far"
