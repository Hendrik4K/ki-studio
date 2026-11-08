"use client"

import { useSyncExternalStore } from "react"

/**
 * Is a file – or a picture from the studio itself – being dragged over the window right now?
 * Then every place that takes one shows "Hier ablegen" at once, not only the one under the
 * pointer, until it is let go. The browser sends `dragover` again and again while something is
 * dragged over the page (also when the pointer rests); when that stops – it left the window – the
 * flag drops after a moment. Listened to in the capture phase, so drop areas that stop the event
 * from bubbling still count.
 */
let dragging = false
let timer: number | undefined
const listeners = new Set<() => void>()

function set(next: boolean) {
  if (next === dragging) return
  dragging = next
  listeners.forEach((listener) => listener())
}

/** files from outside, or a picture/clip dragged out of the studio (its address) – not text */
function carriesMedia(event: DragEvent) {
  const types = event.dataTransfer?.types
  return !!types && (types.includes("Files") || types.includes("text/uri-list"))
}

function onDragOver(event: DragEvent) {
  if (!carriesMedia(event)) return
  set(true)
  window.clearTimeout(timer)
  timer = window.setTimeout(() => set(false), 500)
}

function onDragEnd() {
  window.clearTimeout(timer)
  set(false)
}

function subscribe(listener: () => void) {
  if (!listeners.size) {
    window.addEventListener("dragenter", onDragOver, true)
    window.addEventListener("dragover", onDragOver, true)
    window.addEventListener("drop", onDragEnd, true)
    window.addEventListener("dragend", onDragEnd, true)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size) return
    window.removeEventListener("dragenter", onDragOver, true)
    window.removeEventListener("dragover", onDragOver, true)
    window.removeEventListener("drop", onDragEnd, true)
    window.removeEventListener("dragend", onDragEnd, true)
  }
}

export function useFileDragging(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => dragging,
    () => false
  )
}
