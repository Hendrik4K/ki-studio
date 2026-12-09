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
// aus shot-planer.ts braucht gw-maus.ts nur zuThree: Blender (x, y, z) → three.js (x, z, −y)
const context = { exports: {}, require: () => ({ zuThree: ([x, y, z]) => [x, z, -y] }) }
vm.runInNewContext(out.outputText, context, { filename: file })
const { gwDrehpunkt, gwKameraZiehen, gwKameraZoomen, gwSpeedKamera, gwVersatz } = context.exports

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
// rechts ziehen, waagerecht (Hendrik 08.12.2026): schwenken – nach rechts = mehr nach rechts schauen
const geschwenkt = gwKameraZiehen(k, p, "neigung", 40, 0, 500)
nah(geschwenkt.blick, 10, 0.1)
nah(gwKameraZiehen(k, p, "neigung", -40, 0, 500).blick, -10, 0.1)
nah(geschwenkt.x, k.x)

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

// Rad (Hendrik 08.12.2026): die Kamera fährt vor/zurück, die Brennweite bleibt
const vor = gwKameraZoomen(k, -100, p)
assert.equal(vor.brennweite, 28)
assert.ok(vor.y > k.y) // näher an der Person (y = 0)
const zurueck = gwKameraZoomen(k, 100, p)
assert.ok(zurueck.y < k.y)
// kein Halt vor der Person: immer weiter hinein – durch sie hindurch, der Blick bleibt dabei stehen
let durch = k
for (let i = 0; i < 80; i++) durch = gwKameraZoomen(durch, -100, p)
assert.ok(durch.y > 0.5, `durch die Person: y = ${durch.y}`)
assert.equal(durch.aufPerson, false)
nah(durch.blick, 0, 0.1)
// freier Blick nach vorn (Blick 90° = +x): sie fährt nach +x, die Höhe bleibt
const seitlich = gwKameraZoomen({ ...k, aufPerson: false, blick: 90 }, -100, p)
assert.ok(seitlich.x > 0)
nah(seitlich.y, -2)
nah(seitlich.z, 1.4)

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

// Speed im Blender Studio (Hendrik 08.12.2026): die Kamera in den Koordinaten der GLB-Figur
{
  const info = { unten: [0.1, 0.2, 0.05], oben: [0.1, 0.2, 1.75], vorne: [0, -1, 0], ziele: {} }
  const ohneRaum = { ort: { x: 0, y: 0 }, drehung: 0, hoehe: 0, raum: false }
  const s0 = gwSpeedKamera(k, ohneRaum, info, 4 / 5)
  // Ort: um die Sohle der GLB verschoben, dann three.js (x, z, −y)
  nah(s0.position[0], 0.1, 1e-9)
  nah(s0.position[1], 1.4 + 0.05, 1e-9)
  nah(s0.position[2], -(0.2 - 2), 1e-9)
  // schaut von selbst auf 52 % der Kopfhöhe (87 % der Figur): nach vorn (+y) und etwas nach unten
  const d = s0.ziel.map((z, i) => z - s0.position[i])
  nah(Math.atan2(d[1], Math.hypot(d[0], d[2])), Math.atan2(0.87 * 1.7 * 0.52 - 1.4, 2), 1e-6)
  // hochkant: 36 mm über die Höhe – 28 mm → 2·atan(18/28)
  nah(s0.fov, (2 * Math.atan(18 / 28) * 180) / Math.PI, 1e-6)
  // quer 16:9: die Höhe ist die kürzere Seite
  nah(gwSpeedKamera(k, ohneRaum, info, 16 / 9).fov, (2 * Math.atan(18 / (28 * 16 / 9)) * 180) / Math.PI, 1e-6)
  // im Raum, die Figur bei (1, 1) um 90° gedreht: die Kamera 2 m in −y (Welt) steht 2 m in −x der Figur
  const imRaum = { ort: { x: 1, y: 1 }, drehung: 90, hoehe: 0.3, raum: true }
  const s1 = gwSpeedKamera({ ...k, x: 1, y: -1, aufPerson: false, blick: 0 }, imRaum, info, 4 / 5)
  nah(s1.position[0], 0.1 - 2, 1e-9)
  nah(s1.position[2], -0.2, 1e-9)
  nah(s1.position[1], 0.05 + 1.4 - 0.3, 1e-9)
  // Blick 0° (+y in der Welt) ist in der Figur +x
  const d1 = s1.ziel.map((z, i) => z - s1.position[i])
  nah(d1[0], 1, 1e-9)
  nah(d1[2], 0, 1e-9)
}
console.log("gw-maus: Speed-Kamera stimmt")

