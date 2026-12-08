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
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
  },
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
assert.deepEqual(
  { ...p.platzVerschieben({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, -0.5, 0.1) },
  { x: 0, y: 0.2, w: 0.2, h: 0.2 }
)
const g = p.platzGroesse({ x: 0.7, y: 0.7, w: 0.2, h: 0.2 }, 0.5, -0.5)
assert.equal(g.w, 0.3)
assert.equal(g.h, p.PLATZ_MIN)

// Mülleimer: erst leeren, dann entfernen
let liste = p.shotAendern(p.STANDARD_SHOTS, "vorne", {
  vorschau: "/a.png",
  render: "/b.png",
  renderFuer: "x",
})
assert.equal(liste[0].render, "/b.png")
liste = p.shotLeeren(liste, "vorne")
assert.equal(liste.length, 8)
assert.equal(liste[0].vorschau, undefined)
liste = p.shotLeeren(liste, "vorne")
assert.equal(liste.length, 7)

// eine neue Kamera macht das Render ungültig, ein neuer Name nicht
let mit = p.shotAendern(p.STANDARD_SHOTS, "seite", {
  render: "/r.png",
  renderFuer: "k",
})
assert.equal(
  p.shotAendern(mit, "seite", { name: "Profil" })[1].render,
  "/r.png"
)
assert.equal(p.shotAendern(mit, "seite", { winkel: 270 })[1].render, undefined)
assert.equal(
  p.shotAendern(mit, "seite", { ziel: undefined })[1].ziel,
  undefined
)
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
assert.notEqual(
  p.renderKey(s0, "m1"),
  p.renderKey({ ...s0, format: "1:1" }, "m1")
)
assert.equal(p.shotBild({ vorschau: "/v", render: "/r" }), "/r")
assert.equal(p.shotBild({ vorschau: "/v", render: "/r", ki: "/k" }), "/k")
assert.equal(
  p.shotBild({ vorschau: "/v", render: "/r", ki: "/k", frei: "/f" }),
  "/f"
)

// Blatt fertigstellen: die Art je Platz
const arten = Object.fromEntries(
  p.STANDARD_SHOTS.map((s) => [s.id, p.shotArt(s)])
)
assert.deepEqual(arten, {
  vorne: "ganz",
  seite: "ganz",
  hinten: "ganz",
  gesicht: "gesicht",
  gesicht35: "gesicht",
  kette: "detail",
  hand: "hand",
  schuhe: "fuesse",
})
assert.equal(p.shotArt({ ziel: "hand_links", rahmen: [0, 1] }), "hand")
assert.equal(p.shotArt({ rahmen: [0.05, 0.96] }), "ganz")
assert.equal(p.shotArt({ rahmen: [0.8, 0.95] }), "gesicht")
assert.equal(p.shotArt({ rahmen: [0.4, 0.7] }), "detail")

// KI-Bilder: gehen mit dem Render, gelten nur für dieselbe Figur
let ki = p.shotAendern(p.STANDARD_SHOTS, "vorne", {
  vorschau: "/v",
  render: "/r",
  renderFuer: "x",
})
ki = p.shotAendern(ki, "vorne", {
  ki: "/k",
  frei: "/f",
  kiFuer: p.kiKey(ki[0], "Frau"),
})
assert.equal(ki[0].frei, "/f")
assert.equal(p.shotAendern(ki, "vorne", { name: "Front" })[0].ki, "/k")
assert.equal(
  p.shotAendern(ki, "vorne", { render: "/r", renderFuer: "x" })[0].ki,
  "/k"
)
assert.equal(
  p.shotAendern(ki, "vorne", { render: "/r2", renderFuer: "y" })[0].ki,
  undefined
)
assert.equal(p.shotAendern(ki, "vorne", { winkel: 10 })[0].frei, undefined)
assert.equal(p.shotLeeren(ki, "vorne")[0].ki, undefined)
let auftrag = p.blattShots(ki, "Frau")
assert.equal(auftrag.length, 1)
assert.equal(
  JSON.stringify(auftrag[0]),
  JSON.stringify({
    id: "vorne",
    name: "Vorne",
    art: "ganz",
    bild: "/r",
    platz: p.STANDARD_SHOTS[0].platz,
    ki: "/k",
    frei: "/f",
  })
)
auftrag = p.blattShots(ki, "Mann")
assert.equal(auftrag[0].ki, undefined)
assert.equal(auftrag[0].frei, undefined)

// Speed-Vorschau: dieselbe Kamera wie Blender (kamera_setzen). Werte aus Blender 5.2 gemessen (08.12.2026,
// Professorin agx-matt.blend, ausblenden Bra_Geo, Pose „locker“): Kamera-Ort, Blickrichtung und senkrechter
// Bildwinkel aus calc_matrix_camera – alles in Blender-Koordinaten (Z oben).
const BLENDER = {
  unten: [-30.245, -11.6623, -2.672],
  oben: [30.245, 22.459, 170.5084],
  vorne: [0.0, -1.0, 0.0],
  ziele: {
    hand_links: [28.41951, 13.03039, 74.19446],
    hand_rechts: [-28.41951, 13.03038, 74.19446],
    fuss_links: [12.7661, 2.98474, -0.43729],
    fuss_rechts: [-12.76611, 2.98474, -0.43728],
    haende: [-0.0, 13.03039, 74.19446],
    fuesse: [-0.0, 2.98474, -0.43729],
  },
  faelle: [
    {
      shot: { winkel: 0, neigung: 0, rahmen: [0, 1], brennweite: 50 },
      groesse: [272, 480],
      position: [-0.0, -263.9933, 83.9182],
      blick: [-0.0, 1.0, 0.0],
      fov_y: 39.59775,
      near: 2.69392,
      far: 6112.249,
    },
    {
      shot: { winkel: 90, neigung: 0, rahmen: [0, 1], brennweite: 50 },
      groesse: [272, 480],
      position: [-269.3917, 5.3984, 83.9182],
      blick: [1.0, -0.0, 0.0],
      fov_y: 39.59775,
      near: 2.69392,
      far: 6112.249,
    },
    {
      shot: { winkel: 35, neigung: 12, rahmen: [0.84, 1], brennweite: 85 },
      groesse: [480, 480],
      position: [-41.1101, -53.313, 171.8886],
      blick: [0.561043, 0.801252, -0.207912],
      fov_y: 23.91317,
      near: 0.73275,
      far: 6112.249,
    },
    {
      shot: {
        winkel: 40,
        neigung: 10,
        rahmen: [0, 0.14],
        brennweite: 85,
        ziel: "hand_rechts",
      },
      groesse: [480, 320],
      position: [-89.2991, -59.523, 90.8947],
      blick: [0.633022, 0.754407, -0.173648],
      fov_y: 16.07142,
      near: 0.96173,
      far: 6112.249,
    },
    {
      shot: {
        winkel: 25,
        neigung: 20,
        rahmen: [0, 0.16],
        brennweite: 70,
        ziel: "fuesse",
      },
      groesse: [480, 320],
      position: [-35.9466, -74.103, 30.5209],
      blick: [0.397131, 0.851651, -0.34202],
      fov_y: 19.45516,
      near: 0.90516,
      far: 6112.249,
    },
    {
      shot: { winkel: 300, neigung: -30, rahmen: [0.3, 0.7], brennweite: 24 },
      groesse: [480, 272],
      position: [68.4572, -34.1254, 38.28],
      blick: [-0.75, 0.433013, 0.5],
      fov_y: 46.05099,
      near: 0.91276,
      far: 6112.249,
    },
  ],
}
const info = p.figurInfoLesen({ ...BLENDER, faelle: undefined })
assert.ok(info)
assert.equal(p.figurInfoLesen({ unten: [0, 0] }), null)
assert.deepEqual([...p.zuThree([1, 2, 3])], [1, 3, -2])
const nah = (a, b, toleranz, was) =>
  assert.ok(Math.abs(a - b) <= toleranz, `${was}: ${a} statt ${b}`)
for (const f of BLENDER.faelle) {
  const kam = p.speedKamera(info, f.shot, f.groesse[0] / f.groesse[1])
  const ort = p.zuThree(f.position)
  const was = JSON.stringify(f.shot)
  for (let i = 0; i < 3; i++) nah(kam.position[i], ort[i], 0.01, `Ort ${was}`)
  // Blickrichtung: vom Ort zum Ziel, wie die Blender-Kamera (−Z) schaut
  const d = kam.ziel.map((z, i) => z - kam.position[i])
  const l = Math.hypot(...d)
  const blick = p.zuThree(f.blick)
  for (let i = 0; i < 3; i++) nah(d[i] / l, blick[i], 1e-4, `Blick ${was}`)
  nah(kam.fov, f.fov_y, 1e-3, `Bildwinkel ${was}`)
  nah(kam.near, f.near, 1e-3, `Nahebene ${was}`)
  nah(kam.far, f.far, 0.5, `Fernebene ${was}`)
}

// Maus im Ausschnitt
{
  const k = { winkel: 350, neigung: 0, rahmen: [0.4, 0.6], brennweite: 50 }
  const h = p.kameraZiehen(k, "hoehe", 50, 100, 400)
  assert.equal(h.winkel, 10) // nach rechts gewischt: Drehung weiter, über 360 hinaus wieder bei 0
  assert.deepEqual([...h.rahmen], [0.45, 0.65]) // nach unten gewischt: höher, gleich groß
  assert.equal(h.neigung, 0)
  assert.equal(p.kameraZiehen(k, "neigung", 0, 100, 400).neigung, 25)
  assert.equal(p.kameraZiehen(k, "neigung", 0, 10000, 400).neigung, 60)
  // rechts ziehen, waagerecht (Hendrik 08.12.2026): um die Figur drehen wie links
  assert.equal(p.kameraZiehen(k, "neigung", 50, 0, 400).winkel, 10)
  assert.equal(p.kameraZiehen(k, "neigung", -50, 0, 400).winkel, 330)
  // die Fahrt bleibt beim Ziehen erhalten
  assert.equal(p.kameraZiehen({ ...k, fahrt: 1.5 }, "hoehe", 10, 10, 400).fahrt, 1.5)
  const o = p.kameraZiehen(k, "orbit", -100, -40, 400)
  assert.deepEqual([o.winkel, o.neigung], [310, -10])
  const f = p.kameraZiehen(k, "fahrt", 0, 200, 400)
  assert.ok(f.rahmen[1] - f.rahmen[0] < 0.2) // nach unten gewischt: näher heran
  assert.equal((f.rahmen[0] + f.rahmen[1]) / 2, 0.5)
  // Rad (Hendrik 08.12.2026): die Kamera fährt vor, Brennweite und Ausschnitt bleiben
  const z = p.kameraZoomen(k, -100)
  assert.equal(z.brennweite, 50)
  assert.deepEqual([...z.rahmen], [0.4, 0.6])
  assert.ok(z.fahrt > 0)
  assert.ok(p.kameraZoomen(k, 100).fahrt < 0)
  // kein Halt vor der Figur: weit über die Bildmitte hinaus
  const vorne = p.rahmenAbstand(k)
  let d = k
  for (let i = 0; i < 80; i++) d = p.kameraZoomen(d, -100)
  assert.ok(d.fahrt > vorne + 0.5, `durch die Figur: ${d.fahrt} > ${vorne}`)
  assert.ok(d.fahrt <= vorne + 4.001)
  // zurück zum Anfang: keine Fahrt mehr gespeichert
  assert.equal(p.kameraZoomen({ ...k, fahrt: 0.0001 }, 0).fahrt, undefined)
  assert.equal(p.shotKamera({ ...p.STANDARD_SHOTS[0], fahrt: 0.5 }).fahrt, 0.5)
  assert.equal("fahrt" in p.shotKamera(p.STANDARD_SHOTS[0]), false)
  // Vorschau: halber Weg zur Bildmitte = doppelt so groß; durch die Figur = das Bild bleibt
  const halb = p.shotVersatz(k, { ...k, fahrt: vorne / 2 })
  nah(halb.s, 2, 1e-6, "halber Weg")
  assert.deepEqual({ ...p.shotVersatz(k, { ...k, fahrt: vorne + 1 }) }, { x: 0, y: 0, s: 1 })
  // Speed: dieselbe Fahrt im 3D-Bild – die Kamera steht um die Fahrt näher, der Blick bleibt
  const info2 = p.figurInfoLesen({ unten: [0, 0, 0], oben: [0, 0, 1.7], vorne: [0, -1, 0] })
  assert.ok(info2)
  {
    const a = p.speedKamera(info2, k, 4 / 5)
    const b = p.speedKamera(info2, { ...k, fahrt: 1 }, 4 / 5)
    nah(Math.hypot(...a.position.map((x, i) => x - b.position[i])), 1, 1e-6, "Speed-Fahrt")
    const da = a.ziel.map((x, i) => x - a.position[i])
    const db = b.ziel.map((x, i) => x - b.position[i])
    const la = Math.hypot(...da)
    const lb = Math.hypot(...db)
    for (let i = 0; i < 3; i++) nah(da[i] / la, db[i] / lb, 1e-6, "Speed-Blick")
  }
  assert.equal(
    p.ausgangsKamera({ ...p.STANDARD_SHOTS[3], winkel: 99 }).winkel,
    0
  )
  const eigen = { ...p.STANDARD_SHOTS[0], id: "eigen-1", winkel: 77 }
  assert.equal(p.ausgangsKamera(eigen).winkel, 77)
}

console.log("shot-planer: alles gut")
