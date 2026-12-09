import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import vm from "node:vm"
import { renderToStaticMarkup } from "react-dom/server"
import { createElement } from "react"
import ts from "typescript"

const require = createRequire(import.meta.url)
const root = fileURLToPath(new URL("../", import.meta.url))
function load(file, modules) {
  const result = ts.transpileModule(readFileSync(root + file, "utf8"), {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  })
  assert.equal(result.diagnostics?.length, 0)
  const context = {
    exports: {},
    require: (name) => modules[name] ?? require(name),
  }
  vm.runInNewContext(result.outputText, context)
  return context.exports
}

let pathname = "/claude-konsole"
let lifeSigns = 0
let mirrors = 0
const { StudioBegleitdienste } = load(
  "components/studio/studio-begleitdienste.tsx",
  {
    "next/navigation": { usePathname: () => pathname },
    "@/components/studio/life-sign": {
      LifeSign: () => {
        lifeSigns++
        return "Lebenszeichen"
      },
    },
    "@/components/studio/fern-spiegel": {
      FernSpiegel: () => {
        mirrors++
        return "Fernspiegel"
      },
    },
    // Hinweis „Karte belegt“ (kiste): in der Konsole nie, sonst unsichtbar
    "@/components/studio/karte-hinweis": { KarteHinweis: () => null },
  }
)
for (const route of ["/claude-konsole", "/claude-konsole/"]) {
  pathname = route
  assert.equal(renderToStaticMarkup(createElement(StudioBegleitdienste)), "")
}
assert.equal(lifeSigns, 0)
assert.equal(mirrors, 0)
pathname = "/"
assert.equal(
  renderToStaticMarkup(createElement(StudioBegleitdienste)),
  "LebenszeichenFernspiegel"
)
assert.equal(lifeSigns, 1)
assert.equal(mirrors, 1)

const uploadAsset = () => {
  throw new Error("Test must not upload anything")
}
let consoles = 0
const { ClaudeKonsoleApp } = load("components/studio/claude-konsole-app.tsx", {
  "@/lib/studio/uploads": { uploadAsset },
  "@/components/studio/claude-konsole": {
    ClaudeKonsole: (props) => {
      assert.equal(props.upload, uploadAsset)
      consoles++
      return createElement("section", null, "Claude-Konsole")
    },
  },
})
const html = renderToStaticMarkup(createElement(ClaudeKonsoleApp))
assert.equal(consoles, 1)
assert.match(html, /^<main[^>]*><section>Claude-Konsole<\/section><\/main>$/)

const page = load("app/claude-konsole/page.tsx", {
  "@/components/studio/claude-konsole-app": { ClaudeKonsoleApp },
  // Eigene Farben der Konsole (nur Stylesheet, im Test ohne Bedeutung)
  "./konsole.css": {},
})
assert.equal(page.metadata.title, "Claude-Konsole")
assert.equal(page.metadata.applicationName, "Claude-Konsole")
assert.match(
  renderToStaticMarkup(createElement(page.default)),
  /Claude-Konsole/
)
console.log(
  "Bestanden: eigene App-Ansicht, bestehende Konsole wiederverwendet; keine Studio-Lebenszeichen/Fernspiegelung in der App; bisheriges Studio bleibt erhalten. Keine Netzwerk- oder Claude-Aufrufe."
)
