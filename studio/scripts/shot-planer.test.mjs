// Shot-Planer (Character Sheet Pro): die reinen Regeln aus lib/studio/shot-planer.ts.
// Aufruf: node scripts/shot-planer.test.mjs
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import vm from "node:vm"
import ts from "typescript"

const root = fileURLToPath(new URL("../", import.meta.url))
const file = "lib/studio/shot-planer.ts"
const out = ts.transpileModule(readFileSync(root + file, "utf8"), {
  fileName: file,
  reportDiagnostics: true,
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
})
assert.equal(out.diagnostics?.length, 0)
const context = { exports: {} }
vm.runInNewContext(out.outputText, context)
const p = context.exports

// die acht Standard-Plätze, alle auf dem Blatt
assert.equal(p.STANDARD_SHOTS.length, 8)
for (const s of p.STANDARD_SHOTS) {
  assert.ok(s.platz.x >= 0 && s.platz.x + s.platz.w <= 1.0001, s.id)
  assert.ok(s.platz.y >= 0 && s.platz.y + s.platz.h <= 1.0001, s.id)
}
assert.deepEqual(p.shotsVon({}), p.STANDARD_SHOTS)
assert.equal(p.STANDARD_SHOTS[6].ziel, "hand_rechts")

// Formate und Pixel
assert.deepEqual([...p.verhaeltnis("9:16")], [9, 16])
assert.deepEqual([...p.verhaeltnis("quatsch")], [1, 1])
assert.deepEqual([...p.pixelGroesse("9:16", 480)], [272, 480])
assert.deepEqual([...p.pixelGroesse("3:2", 1536)], [1536, 1024])
assert.deepEqual([...p.pixelGroesse("1:1", 480)], [480, 480])

// Ausschnitt aus Mitte und Größe bleibt in 0 … 1
assert.deepEqual([...p.rahmenAus(0.5, 1)], [0, 1])
assert.deepEqual([...p.rahmenAus(0.98, 0.2)], [0.8, 1])
assert.deepEqual([...p.rahmenAus(0, 0.16)], [0, 0.16])

// Ziel-Chips
assert.equal(p.zielWahl({ rahmen: [0, 1] }), "ganz")
assert.equal(p.zielWahl({ rahmen: [0.84, 1] }), "gesicht")
assert.equal(p.zielWahl({ rahmen: [0, 0.14], ziel: "fuesse" }), "fuesse")
assert.equal(p.zielSetzen("ganz").ziel, undefined)
assert.equal(p.zielSetzen("hand_links").ziel, "hand_links")

// Kamera für die Brücke
const k = p.shotKamera(p.STANDARD_SHOTS[7])
assert.equal(k.art, "shot")
assert.equal(k.ziel, "fuesse")
assert.equal(p.shotKamera(p.STANDARD_SHOTS[0]).ziel, undefined)

// Plätze verschieben und größer ziehen: bleiben auf dem Blatt
const a = { x: 0.9, y: 0.9, w: 0.2, h: 0.2 }
assert.deepEqual({ ...p.platzBegrenzen(a) }, { x: 0.8, y: 0.8, w: 0.2, h: 0.2 })
assert.deepEqual({ ...p.platzVerschieben({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, -0.5, 0.1) }, { x: 0, y: 0.2, w: 0.2, h: 0.2 })
const g = p.platzGroesse({ x: 0.7, y: 0.7, w: 0.2, h: 0.2 }, 0.5, -0.5)
assert.equal(g.w, 0.3)
assert.equal(g.h, p.PLATZ_MIN)

// Mülleimer: erst leeren, dann entfernen
let liste = p.shotAendern(p.STANDARD_SHOTS, "vorne", { vorschau: "/a.png", render: "/b.png", renderFuer: "x" })
assert.equal(liste[0].render, "/b.png")
liste = p.shotLeeren(liste, "vorne")
assert.equal(liste.length, 8)
assert.equal(liste[0].vorschau, undefined)
liste = p.shotLeeren(liste, "vorne")
assert.equal(liste.length, 7)

// eine neue Kamera macht das Render ungültig, ein neuer Name nicht
let mit = p.shotAendern(p.STANDARD_SHOTS, "seite", { render: "/r.png", renderFuer: "k" })
assert.equal(p.shotAendern(mit, "seite", { name: "Profil" })[1].render, "/r.png")
assert.equal(p.shotAendern(mit, "seite", { winkel: 270 })[1].render, undefined)
assert.equal(p.shotAendern(mit, "seite", { ziel: undefined })[1].ziel, undefined)
assert.ok(!("ziel" in p.shotAendern(mit, "seite", { ziel: undefined })[1]))

// neuer Platz: eigene id, Kamera vom Vorbild, auf dem Blatt
const neu = p.neuerShot(p.STANDARD_SHOTS, p.STANDARD_SHOTS[3])
assert.equal(neu.id, "platz9")
assert.equal(neu.format, "1:1")
assert.equal(neu.brennweite, 85)
assert.ok(neu.platz.x + neu.platz.w <= 1 && neu.platz.y + neu.platz.h <= 1)

// Render-Schlüssel hängt an Kamera, Format und Figur
const s0 = p.STANDARD_SHOTS[0]
assert.notEqual(p.renderKey(s0, "m1"), p.renderKey(s0, "m2"))
assert.notEqual(p.renderKey(s0, "m1"), p.renderKey({ ...s0, format: "1:1" }, "m1"))
assert.equal(p.shotBild({ vorschau: "/v", render: "/r" }), "/r")

console.log("shot-planer: alles gut")
