// KI-Studio: lädt den Workflow, den das Studio gerade zeigt, in dieses ComfyUI-Fenster.
// Nur aktiv mit ?kistudio in der Adresse (so öffnet das Studio dieses Fenster).
// Die Brücke hält genau einen „aktuellen Workflow“; ändert er sich (andere Einstellung, anderes
// Werkzeug, Generierung gestartet), wird er hier ersetzt – es stapelt sich nichts.
import { app } from "../../scripts/app.js"

// auf dem Labor-PC kiste (Studio unter 127.0.0.2) die Brücke dort, mit dem Studio-Cookie
const KISTE = location.hostname === "127.0.0.2"
const BRIDGE = KISTE ? "http://127.0.0.2:8199/workflow/aktuell" : "http://127.0.0.1:8189/workflow/aktuell"
const NAME = "KI-Studio.json"

// Zoom so every node is visible, centred. ComfyUI's own "fit view" zooms onto the
// selection instead; below 50 % the node titles would no longer be drawn.
function fitAll() {
  const nodes = app.graph.nodes
  if (!nodes.length) return
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const node of nodes) {
    x0 = Math.min(x0, node.pos[0])
    y0 = Math.min(y0, node.pos[1] - 30) // title bar sits above pos
    x1 = Math.max(x1, node.pos[0] + node.size[0])
    y1 = Math.max(y1, node.pos[1] + node.size[1])
  }
  const element = app.canvas.canvas
  const width = element.clientWidth
  const height = element.clientHeight
  const pad = 80
  const fit = Math.min((width - 2 * pad) / (x1 - x0), (height - 2 * pad) / (y1 - y0), 1)
  const scale = Math.max(0.5, fit)
  app.canvas.ds.scale = scale
  // fits: centred; too big even at 50 %: start top left, where the workflow begins (the loaders)
  app.canvas.ds.offset =
    fit >= 0.5
      ? [width / (2 * scale) - (x0 + x1) / 2, height / (2 * scale) - (y0 + y1) / 2]
      : [pad / scale - x0, (pad + 40) / scale - y0]
  app.canvas.setDirty(true, true)
}

app.registerExtension({
  name: "KIStudio.Workflow",
  async setup() {
    if (!new URLSearchParams(window.location.search).has("kistudio")) return

    const banner = document.createElement("div")
    Object.assign(banner.style, {
      position: "fixed",
      top: "56px",
      left: "50%",
      transform: "translateX(-50%)",
      zIndex: 1000,
      padding: "6px 14px",
      borderRadius: "999px",
      background: "rgba(20, 20, 24, 0.85)",
      border: "1px solid rgba(255, 255, 255, 0.15)",
      color: "#e8e8ec",
      font: "13px system-ui, sans-serif",
      pointerEvents: "none",
    })
    banner.textContent = "KI-Studio: warte auf Workflow …"
    document.body.appendChild(banner)

    let shown = -1
    let busy = false
    async function check() {
      if (busy) return
      busy = true
      try {
        const response = await fetch(BRIDGE, { cache: "no-store", credentials: KISTE ? "include" : "same-origin" })
        const data = await response.json()
        if (data.workflow && data.version !== shown) {
          shown = data.version
          await app.loadApiJson(data.workflow, NAME)
          // once the nodes are laid out: the whole workflow in view
          requestAnimationFrame(() => window.setTimeout(fitAll, 50))
        }
        banner.textContent = data.workflow
          ? `KI-Studio · ${data.titel}${data.laeuft ? " · zuletzt gestartet" : " · Vorschau"}`
          : "KI-Studio: warte auf Workflow …"
      } catch {
        banner.textContent = "KI-Studio: Brücke nicht erreichbar"
      } finally {
        busy = false
      }
    }
    await check()
    // right after opening, ComfyUI still restores its last saved view – fit once more after that
    window.setTimeout(fitAll, 1500)
    window.setInterval(check, 1000)
  },
})
