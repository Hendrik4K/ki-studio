"use client"

import { useEffect } from "react"

const EVERY_MS = 60_000

/** While this page is open, tell the bridge once a minute (and right away when it opens or
    comes back into view), so ComfyUI keeps running – or starts again after it slept. */
export function LifeSign() {
  useEffect(() => {
    const send = () => {
      void fetch("/api/lebenszeichen", { method: "POST" }).catch(() => {})
    }
    const onVisible = () => {
      if (document.visibilityState === "visible") send()
    }
    send()
    const timer = window.setInterval(send, EVERY_MS)
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [])
  return null
}
