// Maus im Live-Bild des Blender Studios: die Umrechnung aus lib/studio/gw-maus.ts.
// Aufruf: node scripts/gw-maus.test.mjs
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import vm from "node:vm"
import ts from "typescript"

const root = fileURLToPath(new URL("../", import.meta.url))
const file = "lib/studio/gw-maus.ts"
const out = ts.transpileModule(readFileSync(root + file, "utf8"), {
  fileName: file,
  reportDiagnostics: true,
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
  },
})
assert.equal(out.diagnostics?.length, 0)
const context = { exports: {}, require: () => ({}) }
vm.runInNewContext(out.outputText, context, { filename: file })
const { gwDrehpunkt, gwKameraZiehen, gwKameraZoomen, gwVersatz } = context.exports

const nah = (a, b, d = 0.02) =>
  assert.ok(Math.abs(a - b) <= d, `${a} sollte etwa ${b} sein`)

// Standard: 2 m vor der Person (y = -2), Höhe 1,4 m, schaut von selbst auf sie
const k = {
  x: 0,
  y: -2,
  z: 1.4,
  blick: 0,
  neigung: 0,
  brennweite: 28,
  aufPerson: true,
  blende: null,
}
const p = gwDrehpunkt({ ort: { x: 0, y: 0 }, hoehe: 0 })
assert.deepEqual({ ...p }, { x: 0, y: 0, z: 1 })

// links ziehen, waagerecht: um die Person, Abstand und Höhe bleiben
const gedreht = gwKameraZiehen(k, p, "hoehe", 225, 0, 500) // 225 px * 0,4° = 90°
nah(Math.hypot(gedreht.x, gedreht.y), 2)
nah(gedreht.z, 1.4)
nah(gedreht.x, 2) // nach rechts gewischt: die Kamera wandert um 90° (von -y nach +x)
nah(gedreht.y, 0)
assert.equal(gedreht.aufPerson, true)

// links ziehen, senkrecht: nach unten = höher, ohne zu kippen; Grenze 2,4 m
const hoch = gwKameraZiehen(k, p, "hoehe", 0, 250, 500)
nah(hoch.z, 2.3)
assert.equal(hoch.neigung, 0)
assert.equal(gwKameraZiehen(k, p, "hoehe", 0, 5000, 500).z, 2.4)

// rechts ziehen: neigen – erst fest auf die Person (Blick 0° = +y), dann nach unten
const geneigt = gwKameraZiehen(k, p, "neigung", 0, 40, 500)
assert.equal(geneigt.aufPerson, false)
nah(geneigt.blick, 0, 0.1)
nah(geneigt.neigung, -11.3 - 10, 0.2) // atan(-0,4/2) ≈ -11,3°, dazu 40 px * 0,25°
assert.equal(gwKameraZiehen(k, p, "neigung", 0, 9999, 500).neigung, -45)

// freier Blick: beim Drehen um die Person dreht der Blick mit, sie bleibt im Bild
const frei = { ...k, aufPerson: false, blick: 0 }
const fd = gwKameraZiehen(frei, p, "hoehe", 225, 0, 500)
nah(fd.blick, -90, 0.1) // die Kamera steht bei +x und schaut nach -x
// Blick zur Person stimmt: Richtung von der Kamera zur Person = Blick
nah((Math.atan2(p.x - fd.x, p.y - fd.y) * 180) / Math.PI, fd.blick, 0.5)

// Alt/Strg: nach unten = näher heran, nie näher als 0,4 m
const naeher = gwKameraZiehen(k, p, "fahrt", 0, 100, 500)
assert.ok(Math.hypot(naeher.x, naeher.y) < 2)
nah(Math.hypot(naeher.x, naeher.y), 2 * Math.exp(-0.4))
assert.ok(Math.hypot(...Object.values(gwKameraZiehen(k, p, "fahrt", 0, 99999, 500)).slice(0, 2)) >= 0.39)

// Umschalt: frei drehen – senkrecht nach unten = mehr von oben (höher), Abstand zur Person bleibt etwa
const orbit = gwKameraZiehen(k, p, "orbit", 0, 80, 500)
assert.ok(orbit.z > k.z)
nah(Math.hypot(orbit.x, orbit.y, orbit.z - p.z), Math.hypot(2, 0.4), 0.05)

// Rad: Brennweite, Grenzen 16–105 mm wie der Regler
assert.ok(gwKameraZoomen(k, -100).brennweite > 28)
assert.equal(gwKameraZoomen(k, 99999).brennweite, 16)
assert.equal(gwKameraZoomen(k, -99999).brennweite, 105)

// Vorschau beim Ziehen (Hendrik 08.12.2026): das alte Bild wandert und wächst wie Blenders neues Bild
const vk = { x: 0.2, y: -5.2, z: 1.1, blick: 0, neigung: 0, brennweite: 26, aufPerson: false, blende: null }
const q = { x: 0.2, y: -2.5, z: 1.0 }
const doppelt = gwVersatz(vk, { ...vk, brennweite: 52 }, q, 16 / 9)
nah(doppelt.s, 2, 0.001)
nah(doppelt.x, 0, 0.001)
nah(doppelt.y, 0, 0.001)
// 0,5 m höher bei festem Blick: die Person rutscht nach unten (2,7 m weit, 26 mm, 16:9 → 0,5 / 2,7 · 26/36 · 16/9)
const hoeher = gwVersatz(vk, { ...vk, z: 1.6 }, q, 16 / 9)
nah(hoeher.y, (0.5 / 2.7) * (26 / 36) * (16 / 9), 0.005)
nah(hoeher.s, 1, 0.001)
// nach unten neigen: die Person rutscht nach oben
assert.ok(gwVersatz(vk, { ...vk, neigung: -10 }, q, 16 / 9).y < -0.1)
// schaut sie von selbst auf die Person, bleibt die Person in der Mitte
nah(gwVersatz({ ...vk, aufPerson: true }, { ...vk, aufPerson: true, z: 1.6 }, q, 16 / 9).y, 0, 0.001)
// die Person hinter der Kamera: keine Vorschau
assert.equal(gwVersatz(vk, { ...vk, y: -1 }, q, 16 / 9), null)

console.log("gw-maus: alle Prüfungen bestanden")
