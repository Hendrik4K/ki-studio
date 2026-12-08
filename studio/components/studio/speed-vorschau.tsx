"use client"

/**
 * Shot-Planer „Speed“ (08.12.2026): die Figur als GLB (einmal aus Blender, comfy-bruecke.py
 * /local/modell-glb), gezeichnet mit three.js – grau wie Ton, einfache Studio-Beleuchtung. Die Kamera
 * steht genau wie in Blender (speedKamera in lib/studio/shot-planer.ts) und folgt jedem Regler sofort.
 * three.js wird nur im Browser geladen (dynamischer Import); beim Verlassen wird alles freigegeben.
 *
 * Statt einer Shot-Kamera geht auch eine eigene Rechnung (Blender Studio, gwSpeedKamera in lib/studio/gw-maus.ts):
 * `kamera` ist dann eine Funktion, die aus den Maßen der Figur die Kamera in deren Koordinaten liefert.
 */

import { useEffect, useLayoutEffect, useRef } from "react"
import type * as THREE from "three"

import { AUF_KISTE } from "@/lib/studio/zugang-namen"
import {
  speedKamera,
  zuThree,
  type SpeedKamera,
  type FigurInfo,
  type PlanShot,
} from "@/lib/studio/shot-planer"

/** Hintergrund wie das Live-Bild aus Blender (dunkle Studiowand) */
const HINTERGRUND = "#1c1b1a"
/** Clay wie ansicht_setzen("clay") in Blender (Base Color, linear) */
const TON: [number, number, number] = [0.62, 0.6, 0.58]

type Welt = {
  renderer: THREE.WebGLRenderer
  szene: THREE.Scene
  kamera: THREE.PerspectiveCamera
}

/** eine Kamera wie im Shot-Planer – oder eine eigene Rechnung aus den Maßen der Figur */
export type SpeedKameraWahl =
  | Pick<
      PlanShot,
      "winkel" | "neigung" | "rahmen" | "brennweite" | "ziel" | "fahrt"
    >
  | ((info: FigurInfo, breiteZuHoehe: number) => SpeedKamera)

type Werte = {
  info: FigurInfo
  kamera: SpeedKameraWahl
  breiteZuHoehe: number
}

/** Kamera wie Blender stellen und ein Bild zeichnen (in der Größe der Leinwand). */
function zeichnen(w: Welt, canvas: HTMLCanvasElement, werte: Werte) {
  const breite = Math.max(1, canvas.clientWidth)
  const hoehe = Math.max(1, canvas.clientHeight)
  if (canvas.width !== Math.round(breite * w.renderer.getPixelRatio()))
    w.renderer.setSize(breite, hoehe, false)
  const c =
    typeof werte.kamera === "function"
      ? werte.kamera(werte.info, werte.breiteZuHoehe)
      : speedKamera(werte.info, werte.kamera, werte.breiteZuHoehe)
  w.kamera.position.set(...c.position)
  w.kamera.up.set(0, 1, 0)
  w.kamera.lookAt(...c.ziel)
  w.kamera.fov = c.fov
  w.kamera.near = c.near
  w.kamera.far = c.far
  w.kamera.aspect = breite / hoehe
  w.kamera.updateProjectionMatrix()
  w.renderer.render(w.szene, w.kamera)
}

export function SpeedVorschau({
  glb,
  info,
  kamera,
  breiteZuHoehe,
  onStandbild,
  onStand,
  className,
}: {
  /** URL der GLB auf der Brücke */
  glb: string
  info: FigurInfo
  kamera: Werte["kamera"]
  /** Breite / Höhe des Bildes (wie das Live-Bild) */
  breiteZuHoehe: number
  /** bekommt eine Funktion, die ein Standbild als data:-URL liefert („Pose speichern“ ohne Blender-Bild) */
  onStandbild?: (holen: (() => string | null) | null) => void
  /** lädt / fertig / Fehler – für den Hinweis über dem Bild */
  onStand?: (stand: { laedt: boolean; fehler?: string }) => void
  className?: string
}) {
  const leinwand = useRef<HTMLCanvasElement>(null)
  const welt = useRef<Welt | null>(null)
  // die neuesten Werte für das Zeichnen (ohne die Szene neu zu bauen)
  const jetzt = useRef<Werte>({ info, kamera, breiteZuHoehe })
  const rueckmeldung = useRef({ onStand, onStandbild })
  useLayoutEffect(() => {
    jetzt.current = { info, kamera, breiteZuHoehe }
    rueckmeldung.current = { onStand, onStandbild }
  })

  // Szene aufbauen und die GLB laden – je Figur einmal
  useEffect(() => {
    const canvas = leinwand.current
    if (!canvas) return
    let aus = false
    let aufraeumen: (() => void) | null = null
    rueckmeldung.current.onStand?.({ laedt: true })
    void (async () => {
      try {
        const [three, { GLTFLoader }] = await Promise.all([
          import("three"),
          import("three/addons/loaders/GLTFLoader.js"),
        ])
        const antwort = await fetch(glb, {
          credentials: AUF_KISTE ? "include" : "same-origin",
        })
        if (!antwort.ok)
          throw new Error(`Die 3D-Figur fehlt (${antwort.status}).`)
        const daten = await antwort.arrayBuffer()
        if (aus) return
        const gltf = await new GLTFLoader().parseAsync(daten, "")
        if (aus) return

        const renderer = new three.WebGLRenderer({
          canvas,
          antialias: true,
          // „Pose speichern“ liest das Bild mit toDataURL
          preserveDrawingBuffer: true,
        })
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
        const szene = new three.Scene()
        szene.background = new three.Color(HINTERGRUND)
        const ton = new three.MeshStandardMaterial({
          color: new three.Color().setRGB(...TON, three.LinearSRGBColorSpace),
          roughness: 0.55,
          metalness: 0,
        })
        const geometrien: THREE.BufferGeometry[] = []
        gltf.scene.traverse((obj) => {
          const netz = obj as THREE.Mesh
          if (!netz.isMesh) return
          const alt = Array.isArray(netz.material)
            ? netz.material
            : [netz.material]
          for (const m of alt) m.dispose()
          netz.material = ton
          geometrien.push(netz.geometry)
        })
        szene.add(gltf.scene)

        // einfache Studio-Beleuchtung: Himmel/Boden und ein Hauptlicht vorne links oben (an der Figur fest)
        const { unten, oben, vorne } = jetzt.current.info
        const groesse = oben[2] - unten[2]
        const mx = (unten[0] + oben[0]) / 2
        const my = (unten[1] + oben[1]) / 2
        const mitte = zuThree([mx, my, unten[2] + 0.62 * groesse])
        szene.add(new three.HemisphereLight(0xf2f0ec, 0x3a3836, 1.1))
        const haupt = new three.DirectionalLight(0xffffff, 2.2)
        const links: [number, number] = [-vorne[1], vorne[0]]
        haupt.position.set(
          ...zuThree([
            mx + (vorne[0] * 0.8 + links[0] * 0.6) * groesse * 2,
            my + (vorne[1] * 0.8 + links[1] * 0.6) * groesse * 2,
            oben[2] + 0.7 * groesse,
          ])
        )
        haupt.target.position.set(...mitte)
        szene.add(haupt, haupt.target)

        welt.current = {
          renderer,
          szene,
          kamera: new three.PerspectiveCamera(),
        }
        const neu = () => {
          if (welt.current) zeichnen(welt.current, canvas, jetzt.current)
        }
        const beobachter = new ResizeObserver(neu)
        beobachter.observe(canvas)
        const melden = rueckmeldung.current.onStandbild
        melden?.(() => {
          neu()
          try {
            return canvas.toDataURL("image/png")
          } catch {
            return null
          }
        })
        aufraeumen = () => {
          beobachter.disconnect()
          melden?.(null)
          for (const g of geometrien) g.dispose()
          ton.dispose()
          renderer.dispose()
          renderer.forceContextLoss()
          welt.current = null
        }
        neu()
        rueckmeldung.current.onStand?.({ laedt: false })
      } catch (caught) {
        if (aus) return
        rueckmeldung.current.onStand?.({
          laedt: false,
          fehler:
            caught instanceof Error
              ? caught.message
              : "Die 3D-Figur ließ sich nicht laden.",
        })
      }
    })()
    return () => {
      aus = true
      aufraeumen?.()
    }
  }, [glb])

  // jede Kamera-Änderung: sofort neu zeichnen – verglichen wird, was das Bild ändert (kamera.rahmen ist je
  // Darstellung ein neues Feld; eine eigene Rechnung über ihr Ergebnis)
  const kameraKey = JSON.stringify(
    typeof kamera === "function" ? kamera(info, breiteZuHoehe) : kamera
  )
  useEffect(() => {
    const canvas = leinwand.current
    if (welt.current && canvas)
      zeichnen(welt.current, canvas, jetzt.current)
  }, [info, kameraKey, breiteZuHoehe])

  return (
    <canvas
      ref={leinwand}
      className={className}
      aria-label="Speed-Vorschau: die Figur in Grau, gezeichnet im Browser"
    />
  )
}
