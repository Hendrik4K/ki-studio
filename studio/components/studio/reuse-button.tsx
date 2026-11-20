"use client"

import { Copy } from "lucide-react"

import { cn } from "@/lib/utils"

/** "Einstellungen nutzen": the classic copy symbol (two squares). On hover the words slide in
    to its left and both squares glow in the studio green. Used wherever a result offers its
    settings back (tile rail, bar under the opened picture). */
export function ReuseButton({
  label,
  onClick,
  className,
  iconClass,
  stopPointer,
}: {
  label: string
  onClick: () => void
  className: string
  iconClass: string
  stopPointer?: boolean
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn("group/reuse relative", className)}
      onPointerDown={
        stopPointer ? (event) => event.stopPropagation() : undefined
      }
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-full mr-2 translate-x-3 -translate-y-1/2 rounded-full bg-black/80 px-3 py-1 text-xs font-medium whitespace-nowrap text-primary opacity-0 backdrop-blur-md transition-[opacity,translate] duration-200 ease-out group-hover/reuse:translate-x-0 group-hover/reuse:opacity-100 group-focus-visible/reuse:translate-x-0 group-focus-visible/reuse:opacity-100 motion-reduce:transition-none"
      >
        Einstellungen nutzen
      </span>
      <Copy
        className={cn(
          iconClass,
          "transition-colors group-hover/reuse:text-primary group-focus-visible/reuse:text-primary"
        )}
      />
    </button>
  )
}
