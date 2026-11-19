"use client"

import { useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"

function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("`") ? (
      <code key={i} className="rounded bg-white/10 px-1 font-mono text-[0.9em]">
        {part.slice(1, -1)}
      </code>
    ) : part.startsWith("**") ? (
      <strong key={i}>{part.slice(2, -2)}</strong>
    ) : (
      part
    )
  )
}
function Code({ code, language }: { code: string; language: string }) {
  const [status, setStatus] = useState("Kopieren")
  return (
    <div className="my-2 overflow-hidden rounded-lg border border-white/10">
      <div className="flex items-center justify-between bg-white/5 px-2 py-1 text-xs text-muted-foreground">
        <span>{language || "Code"}</span>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            void navigator.clipboard.writeText(code).then(
              () => setStatus("Kopiert"),
              () => setStatus("Kopieren fehlgeschlagen")
            )
          }}
        >
          {status}
        </Button>
      </div>
      <pre className="overflow-x-auto p-3 text-xs">
        <code>{code}</code>
      </pre>
    </div>
  )
}

// Deliberately renders text only: no raw HTML, remote images or scriptable links.
export function ClaudeAntwort({ text }: { text: string }) {
  const lines = text.split("\n"),
    blocks: ReactNode[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (line.startsWith("```")) {
      const language = line.slice(3).trim(),
        code: string[] = []
      i++
      while (i < lines.length && !lines[i].startsWith("```"))
        code.push(lines[i++])
      if (i < lines.length) i++
      blocks.push(
        <Code key={blocks.length} code={code.join("\n")} language={language} />
      )
    } else if (/^#{1,6}\s/.test(line)) {
      blocks.push(
        <p
          role="heading"
          aria-level={Math.min(6, line.match(/^#+/)![0].length + 1)}
          key={blocks.length}
          className="mt-3 mb-1 font-semibold"
        >
          {inline(line.replace(/^#+\s/, ""))}
        </p>
      )
      i++
    } else if (/^\s*(?:[-*+] |\d+[.)] )/.test(line)) {
      const ordered = /^\s*\d/.test(line),
        items: ReactNode[] = []
      while (
        i < lines.length &&
        (ordered ? /^\s*\d+[.)] / : /^\s*[-*+] /).test(lines[i])
      ) {
        items.push(
          <li key={items.length}>
            {inline(lines[i++].replace(/^\s*(?:[-*+] |\d+[.)] )/, ""))}
          </li>
        )
      }
      blocks.push(
        ordered ? (
          <ol key={blocks.length} className="my-2 list-decimal space-y-1 pl-5">
            {items}
          </ol>
        ) : (
          <ul key={blocks.length} className="my-2 list-disc space-y-1 pl-5">
            {items}
          </ul>
        )
      )
    } else if (!line.trim()) {
      i++
    } else {
      const paragraph = [lines[i++]]
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(```|#{1,6}\s|\s*[-*+] |\s*\d+[.)] )/.test(lines[i])
      )
        paragraph.push(lines[i++])
      blocks.push(
        <p key={blocks.length} className="my-1 whitespace-pre-wrap">
          {inline(paragraph.join("\n"))}
        </p>
      )
    }
  }
  return <div className="min-w-0 break-words">{blocks}</div>
}
