"""3D-Kleidung aus einem GarmentCode-Schnittmuster: Teile vernetzen, zusammennähen, auf dem Körper drapieren.

Aufruf:  kleidung-venv/bin/python -I drapieren.py SPEZIFIKATION.json ZIELORDNER [--nur-netz] [--darunter X_sim.obj]
Am Ende steht eine Zeile „ERGEBNIS {…}“ mit den erzeugten Dateien und Prüfwerten, unterwegs „SCHRITT …“.
Mit --darunter fällt das Stück über schon drapierte Kleidung (das Oberteil über die Hose) statt in sie hinein.

Es ist GarmentCodes eigene Stoffsimulation (pygarment.meshgen, XPBD-Löser aus dem Warp-Fork von GarmentCodeData):
echte Nähte als Federn, Schwerkraft, Körperkollision, Selbstkollision. Die vorhandene GarmentCodeRC-Installation
von ChatGarment bleibt unverändert; hier werden nur zwei Teile ersetzt:
- die Dreiecksvernetzung der Schnittteile: CGAL gibt es für Python 3.14 nicht → Triangle (über libigl)
- die Vorschaubilder mit pyrender (nicht installiert) → entfallen, gerendert wird in Blender
"""
import argparse
import json
import shutil
import sys
import time
import types
from pathlib import Path

GARMENTCODE = Path.home() / "ki-studio" / "chatgarment" / "GarmentCodeRC"
sys.path[:0] = [str(GARMENTCODE.parent), str(GARMENTCODE)]
# übersetzte Python-Dateien in unseren Ordner statt als __pycache__ neben GarmentCodeRC – dort ändert sich nichts
sys.pycache_prefix = str(Path(__file__).resolve().parent / "pycache")

import numpy as np  # noqa: E402
import numpy2_kompat  # noqa: E402,F401 – vor GarmentCodeRC (np.cross für 2D wie in NumPy 1)


def log(text):
    print(f"[drapieren] {text}", flush=True)


def schritt(text):
    """Für die Brücke: was gerade passiert (steht im Studio am Baustein)."""
    print(f"SCHRITT {text}", flush=True)


def _cgal_platzhalter():
    """triangulation_utils importiert CGAL beim Laden; aufgerufen wird davon nichts mehr (siehe gen_panel_mesh)."""
    def fehlt(name):
        def aufruf(*_args, **_kwargs):
            raise RuntimeError(f"CGAL.{name} ist hier durch Triangle ersetzt")
        return aufruf

    cgal = types.ModuleType("CGAL")
    for teil, namen in {
        "CGAL_Kernel": ["Point_2"],
        "CGAL_Mesh_2": ["Mesh_2_Constrained_Delaunay_triangulation_2", "Delaunay_mesh_size_criteria_2",
                        "refine_Delaunay_mesh_2"],
        "CGAL_Triangulation_2": ["Constrained_Delaunay_triangulation_2"],
    }.items():
        modul = types.ModuleType(f"CGAL.{teil}")
        for name in namen:
            setattr(modul, name, fehlt(name))
        setattr(cgal, teil, modul)
        sys.modules[modul.__name__] = modul
    sys.modules["CGAL"] = cgal


def _ohne_pyrender():
    modul = types.ModuleType("pygarment.meshgen.render.pythonrender")
    modul.render_images = lambda *_args, **_kwargs: None  # Bilder macht Blender
    sys.modules[modul.__name__] = modul


_cgal_platzhalter()
_ohne_pyrender()

import igl  # noqa: E402
import igl.triangle  # noqa: E402
import yaml  # noqa: E402

_facet_components = igl.facet_components


def _nur_komponenten(faces):
    """libigl 2.6 gibt (Anzahl, Komponenten) zurück – GarmentCode (UV-Layout) erwartet wie bei 2.5 nur die Komponenten."""
    antwort = _facet_components(faces)
    return antwort[1] if isinstance(antwort, tuple) else antwort


igl.facet_components = _nur_komponenten

from pygarment.data_config import Properties  # noqa: E402
from pygarment.meshgen import boxmeshgen  # noqa: E402
from pygarment.meshgen import triangulation_utils as tri_utils  # noqa: E402
from pygarment.meshgen.sim_config import PathCofig  # noqa: E402


def gen_panel_mesh(self, mesh_resolution, plot=False, check=False):
    """Ersatz für Panel.gen_panel_mesh (CGAL): gleiche Vorgaben, gleiches Ergebnis-Format.

    Die Randpunkte bleiben unverändert und in derselben Reihenfolge vorn – die Nähte zeigen auf sie (edge.vertex_range).
    CGAL: Mindestwinkel ≈ 20,7° (Formkriterium 0,125), längste Kante 1,43 × Auflösung, neue Randpunkte wieder entfernt.
    Triangle: gleicher Mindestwinkel (q), Fläche eines gleichseitigen Dreiecks dieser Kante (a), gar keine neuen
    Randpunkte (Y); konkave Teile schneidet Triangle selbst zu (p).
    """
    rand = np.asarray(self.panel_vertices, dtype=np.float64)
    kanten = tri_utils.get_edge_vert_ids(self.edges).astype(np.int64)
    kante = 1.43 * mesh_resolution
    punkte, dreiecke, *_ = igl.triangle.triangulate(rand, kanten, flags=f"pYq20.7a{0.433 * kante * kante:.4f}Q")
    if len(punkte) < len(rand) or not np.array_equal(punkte[: len(rand)], rand):
        raise boxmeshgen.PatternLoadingError(f"{self.panel_name}: Randpunkte beim Vernetzen verändert")
    self.panel_vertices = list(punkte)
    self.panel_faces = list(dreiecke)


boxmeshgen.Panel.gen_panel_mesh = gen_panel_mesh

HIER = Path(__file__).resolve().parent
KOERPER = GARMENTCODE / "assets" / "bodies"
DURCHSCHNITT = "mean_all"  # GarmentCodes Durchschnittskörper – für ihn zeichnet das Studio ohne eigene Maße
# so viel dicker ist die untere Lage als Hindernis (in m): das obere Stück bleibt ein paar Millimeter darüber, auch wo
# GarmentCodes Kollisionsdicke (2,5 mm) an Bund und Nähten nicht ganz reicht
LUFT_ZWISCHEN_LAGEN = 0.003


def koerperwerte(pfad: Path):
    with open(pfad) as fh:
        return {k: float(v) for k, v in ((yaml.safe_load(fh) or {}).get("body") or {}).items()
                if isinstance(v, (int, float))}


def hoehen(werte):
    """Boden, Hüfte, Taille, Brust, Halsansatz, Scheitel in cm – wie GarmentCodes assets/bodies/body_params.py."""
    hals = werte["height"] - werte["head_l"]
    taille = hals - werte["waist_line"]
    return [0.0, taille - werte["hips_line"], taille, hals - werte["bust_line"], hals, werte["height"]]


def angepasster_koerper(masse: Path, ordner: Path):
    """Ist der Schnitt für eigene Maße gezeichnet, wird GarmentCodes Durchschnittskörper zonenweise darauf gestreckt:
    die Höhen stückweise linear (Hüfte, Taille, Brust, Hals, Scheitel), die Weite je Höhe mit dem Verhältnis von
    Hüft-, Taillen- und Brustumfang (darunter wie die Hüfte, darüber wie die Brust). Eine Näherung – ein echtes
    Körpermodell zu beliebigen Maßen bringt GarmentCode nicht mit. Gibt den Körper-Ordner zurück, sonst None."""
    eigen, mittel = koerperwerte(masse), koerperwerte(KOERPER / f"{DURCHSCHNITT}.yaml")
    wichtig = ("height", "head_l", "waist_line", "hips_line", "bust_line", "bust", "waist", "hips")
    # GarmentCode speichert die Maße gerundet (Größe 171,0 statt 171,99) – gleich heißt: höchstens 1 % daneben
    if any(k not in eigen for k in wichtig) or all(abs(eigen[k] - mittel[k]) <= max(1.0, 0.01 * mittel[k])
                                                   for k in wichtig):
        return None
    punkte, dreiecke = igl.read_triangle_mesh(str(KOERPER / f"{DURCHSCHNITT}.obj"))  # in Metern, y oben
    hoehe = punkte[:, 1] * 100
    weite = np.interp(hoehe, hoehen(mittel)[1:4],
                      [eigen["hips"] / mittel["hips"], eigen["waist"] / mittel["waist"], eigen["bust"] / mittel["bust"]])
    achse = punkte[:, [0, 2]].mean(axis=0)
    punkte[:, 0] = achse[0] + (punkte[:, 0] - achse[0]) * weite
    punkte[:, 2] = achse[1] + (punkte[:, 2] - achse[1]) * weite
    punkte[:, 1] = np.interp(hoehe, hoehen(mittel), hoehen(eigen)) / 100
    ordner.mkdir(parents=True, exist_ok=True)
    igl.write_triangle_mesh(str(ordner / "koerper.obj"), punkte, dreiecke)
    (ordner / "koerper.yaml").write_text(masse.read_text())
    (ordner / "ggg_body_segmentation.json").write_text((KOERPER / "ggg_body_segmentation.json").read_text())
    return ordner


def mit_darunter(ordner: Path, name: str, darunter, ziel: Path):
    """Für ein Stück, das über anderer Kleidung liegt (Oberteil über der Hose): Körper und die schon drapierte
    Kleidung als ein Hindernis – GarmentCode kennt nur einen Körper, also ein gemeinsames Netz. Die Körperpunkte
    bleiben vorn, so gilt GarmentCodes Körper-Segmentierung weiter. Gibt den neuen Körper-Ordner zurück."""
    punkte, dreiecke = igl.read_triangle_mesh(str(ordner / f"{name}.obj"))  # in Metern, y oben
    unten = max(0.0, -punkte[:, 1].min() * 100)  # wie garment.py: die Simulation stellt die Füße auf y = 0 (in cm)
    alle_punkte, alle_dreiecke, anzahl = [punkte], [dreiecke], len(punkte)
    for pfad in darunter:
        stoff, stoff_dreiecke, _, _ = obj_lesen(pfad)
        stoff[:, 1] -= unten
        stoff /= 100.0
        # jede Fläche zeigt vom Körper weg – die Kollision liest innen und außen an der Flächennormale ab
        a, b, c = (stoff[stoff_dreiecke[:, i]] for i in range(3))
        mitte = (a + b + c) / 3
        naechste = igl.signed_distance(mitte, punkte, dreiecke)[2]
        innen = (np.cross(b - a, c - a) * (mitte - naechste)).sum(1) < 0
        stoff_dreiecke[innen] = stoff_dreiecke[innen][:, [0, 2, 1]]
        stoff += igl.per_vertex_normals(stoff, stoff_dreiecke) * LUFT_ZWISCHEN_LAGEN
        alle_punkte.append(stoff)
        alle_dreiecke.append(stoff_dreiecke + anzahl)
        anzahl += len(stoff)
    ziel.mkdir(parents=True, exist_ok=True)
    igl.write_triangle_mesh(str(ziel / "koerper.obj"), np.vstack(alle_punkte), np.vstack(alle_dreiecke))
    shutil.copy(ordner / f"{name}.yaml", ziel / "koerper.yaml")
    shutil.copy(ordner / "ggg_body_segmentation.json", ziel / "ggg_body_segmentation.json")
    return ziel


def einstellungen(ziel: Path, koerper: Path):
    """GarmentCodes Vorgaben (default_sim_props.yaml) mit den Abweichungen für die CPU aus sim_cpu.yaml."""
    props = Properties(str(GARMENTCODE / "assets" / "Sim_props" / "default_sim_props.yaml"))
    with open(HIER / "sim_cpu.yaml") as fh:
        anders = yaml.safe_load(fh)
    props["sim"]["config"].update(anders.get("sim", {}))
    uv = props["render"]["config"]["uv_texture"]
    uv.update(anders.get("uv_texture", {}))
    uv["fabric_grain_texture_path"] = str(GARMENTCODE / "assets" / "img" / "fabric_texture.png")
    props.set_section_stats("sim", fails={}, sim_time={}, spf={}, fin_frame={}, body_collisions={},
                            self_collisions={})
    props.set_section_stats("render", render_time={})
    system = ziel / "system.json"
    system.write_text(json.dumps({"output": str(ziel), "bodies_default_path": str(koerper),
                                  "sim_configs_path": str(GARMENTCODE / "assets" / "Sim_props")}, indent=1))
    return props, system


def obj_lesen(pfad: Path):
    """Punkte, Dreiecke, UVs und UV-Dreiecke einer GarmentCode-OBJ („f v/vt …“).

    Selbst gelesen statt mit trimesh: trimesh teilt Punkte an UV-Grenzen auf – dann wären die Nähte offene Ränder.
    """
    punkte, uvs, dreiecke, uv_dreiecke = [], [], [], []
    with open(pfad) as fh:
        for zeile in fh:
            if zeile.startswith("v "):
                punkte.append(zeile.split()[1:4])
            elif zeile.startswith("vt "):
                uvs.append(zeile.split()[1:3])
            elif zeile.startswith("f "):
                ecken = [teil.split("/") for teil in zeile.split()[1:4]]
                dreiecke.append([int(e[0]) - 1 for e in ecken])
                if len(ecken[0]) > 1 and ecken[0][1]:
                    uv_dreiecke.append([int(e[1]) - 1 for e in ecken])
    return (np.array(punkte, float), np.array(dreiecke, np.int64), np.array(uvs, float),
            np.array(uv_dreiecke, np.int64))


def _kanten(dreiecke):
    return np.concatenate([dreiecke[:, [0, 1]], dreiecke[:, [1, 2]], dreiecke[:, [2, 0]]])


def netz_pruefen(pfad: Path):
    """Kennzahlen eines Kleidungsnetzes (cm): Größe, offene Ränder, kaputte Kanten, Stofffläche."""
    punkte, dreiecke, _, _ = obj_lesen(pfad)
    _, anzahl = np.unique(np.sort(_kanten(dreiecke), axis=1), axis=0, return_counts=True)
    a, b, c = (punkte[dreiecke[:, i]] for i in range(3))
    return {
        "punkte": int(len(punkte)),
        "dreiecke": int(len(dreiecke)),
        "rand_kanten": int((anzahl == 1).sum()),  # Bund, Saum, Ärmel – Nähte sind geschlossen
        "mehrfach_kanten": int((anzahl > 2).sum()),  # 0 = sauber zusammengenäht
        "flaeche_m2": round(float(np.linalg.norm(np.cross(b - a, c - a), axis=1).sum() / 2e4), 3),
        "groesse_cm": [round(float(x), 1) for x in punkte.max(0) - punkte.min(0)],
        "unten_oben_cm": [round(float(punkte[:, 1].min()), 1), round(float(punkte[:, 1].max()), 1)],
        "endliche_werte": bool(np.isfinite(punkte).all()),
    }


def uv_massstab(boxmesh: Path):
    """cm je UV-Einheit in u und v. GarmentCode normiert das UV-Layout getrennt je Achse; im ungenähten Netz liegen
    die Teile flach, also gilt dort Kantenlänge² = (du·su)² + (dv·sv)². Gerechnet mit fast waagerechten bzw.
    fast senkrechten Kanten, Median gegen die wenigen verzogenen Dreiecke an den Nähten."""
    punkte, dreiecke, uvs, uv_dreiecke = obj_lesen(boxmesh)
    laenge = np.linalg.norm(np.diff(punkte[_kanten(dreiecke)], axis=1)[:, 0], axis=1)
    du, dv = np.abs(np.diff(uvs[_kanten(uv_dreiecke)], axis=1)[:, 0]).T
    waagerecht, senkrecht = (du > 10 * dv) & (du > 0), (dv > 10 * du) & (dv > 0)
    return [round(float(np.median(laenge[waagerecht] / du[waagerecht])), 2),
            round(float(np.median(laenge[senkrecht] / dv[senkrecht])), 2)]


def schnitt_flaeche(pfad: Path, uv_cm):
    """Stofffläche des flachen Schnitts (m²) – aus dem UV-Layout, das die Teile in ihren echten 2D-Maßen enthält."""
    _, _, uvs, uv_dreiecke = obj_lesen(pfad)
    flach = uvs * np.asarray(uv_cm)
    a, b, c = (flach[uv_dreiecke[:, i]] for i in range(3))
    return round(float(np.abs((b - a)[:, 0] * (c - a)[:, 1] - (b - a)[:, 1] * (c - a)[:, 0]).sum() / 2e4), 3)


def drapierung_pruefen(sim: Path, uv_cm, koerper: Path):
    """Sitzt der Stoff auf dem Körper? Abstand jedes Stoffpunkts zur Körperoberfläche (negativ = im Körper) und
    Dehnung jeder Dreieckskante gegenüber derselben Kante im flachen Schnitt (UV-Layout in cm = Ruhelänge)."""
    punkte, dreiecke, uvs, uv_dreiecke = obj_lesen(sim)
    k_punkte, k_dreiecke = igl.read_triangle_mesh(str(koerper))
    k_punkte = k_punkte * 100.0  # Körper-OBJ in Metern, die Simulation in cm (garment.py: b_scale)
    k_punkte[:, 1] -= min(k_punkte[:, 1].min(), 0.0)  # wie garment.py: Füße auf y = 0
    abstand = igl.signed_distance(punkte, k_punkte, k_dreiecke)[0]
    lang = np.linalg.norm(np.diff(punkte[_kanten(dreiecke)], axis=1)[:, 0], axis=1)
    ruhe = np.linalg.norm(np.diff((uvs * np.asarray(uv_cm))[_kanten(uv_dreiecke)], axis=1)[:, 0], axis=1)
    dehnung = lang / np.maximum(ruhe, 1e-6) - 1.0
    return {
        "abstand_koerper_cm": {"min": round(float(abstand.min()), 2), "median": round(float(np.median(abstand)), 2)},
        "punkte_im_koerper": int((abstand < -0.25).sum()),  # tiefer als GarmentCodes Kollisionsdicke 0,25 cm
        "dehnung_prozent": {"median": round(float(np.median(np.abs(dehnung)) * 100), 1),
                            "95_prozent": round(float(np.percentile(np.abs(dehnung), 95) * 100), 1),
                            "max_gedehnt": round(float(dehnung.max() * 100), 1),
                            "max_gestaucht": round(float(-dehnung.min() * 100), 1)},
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("spezifikation", type=Path)
    parser.add_argument("ziel", type=Path)
    parser.add_argument("--nur-netz", action="store_true", help="nur vernetzen und nähen, nicht simulieren")
    parser.add_argument("--darunter", type=Path, action="append", default=[],
                        help="schon drapierte Kleidung (…_sim.obj), über die dieses Stück fällt – auch mehrmals")
    args = parser.parse_args()

    spec = args.spezifikation.resolve()
    name = spec.stem.rpartition("_")[0]  # valid_garment_lower_specification → valid_garment_lower
    args.ziel.mkdir(parents=True, exist_ok=True)
    eigen = angepasster_koerper(spec.parent / "body_measurements.yaml", args.ziel.resolve() / "koerper")
    ordner, koerper_name = (eigen, "koerper") if eigen else (KOERPER, DURCHSCHNITT)
    koerper = ordner / f"{koerper_name}.obj"  # der echte Körper: für die Prüfung und für Blender
    if args.darunter:
        ordner = mit_darunter(ordner, koerper_name, args.darunter, args.ziel.resolve() / "koerper_mit_darunter")
        koerper_name = "koerper"
    props, system = einstellungen(args.ziel.resolve(), ordner)
    paths = PathCofig(in_element_path=spec.parent, out_path=str(args.ziel.resolve()), in_name=name,
                      body_name=koerper_name, smpl_body=False, add_timestamp=False, system_path=str(system))
    if eigen:
        log("Schnitt mit eigenen Maßen: Durchschnittskörper zonenweise daran angepasst")
    if args.darunter:
        log(f"fällt über {len(args.darunter)} schon drapierte(s) Kleidungsstück(e) – sie sind Teil des Hindernisses")

    schritt("Schnittteile vernetzen und Nähte verbinden")
    start = time.time()
    boxmesh = boxmeshgen.BoxMesh(paths.in_g_spec, props["sim"]["config"]["resolution_scale"])
    boxmesh.load()
    boxmesh.serialize(paths, store_panels=False, uv_config=props["render"]["config"]["uv_texture"])
    props.serialize(paths.element_sim_props)
    ergebnis = {
        "kleidung": name,
        "teile": len(boxmesh.panels),
        "naehte": len(boxmesh.stitches),
        "netz_sekunden": round(time.time() - start, 1),
        "ungenaeht": {"datei": str(paths.g_box_mesh), **netz_pruefen(paths.g_box_mesh)},
        "uv_cm": uv_massstab(paths.g_box_mesh),
    }
    ergebnis["schnitt_flaeche_m2"] = schnitt_flaeche(paths.g_box_mesh, ergebnis["uv_cm"])
    log(f"Netz: {ergebnis['ungenaeht']['punkte']} Punkte, {ergebnis['ungenaeht']['dreiecke']} Dreiecke, "
        f"{ergebnis['teile']} Teile, {ergebnis['naehte']} Nähte ({ergebnis['netz_sekunden']} s)")

    if not args.nur_netz:
        import warp

        warp.config.kernel_cache_dir = str(HIER / "warp-cache")  # übersetzte Kernel, beim nächsten Mal sofort da
        from pygarment.meshgen import simulation

        def fortschritt(bild, hoechstens):
            if bild % 10 == 0:
                print(f"FORTSCHRITT {bild} {hoechstens} {time.time() - start:.0f}", flush=True)

        simulation.update_progress = fortschritt  # statt GarmentCodes Konsolen-Balken (\r ohne Zeilenende)
        run_sim = simulation.run_sim

        schritt("Stoff fällt auf den Körper (Simulation)")
        start = time.time()
        run_sim(boxmesh.name, props, paths, save_v_norms=False, store_usd=False, optimize_storage=False,
                verbose=False)
        props.serialize(paths.element_sim_props)
        stats = props["sim"]["stats"]
        ergebnis["simulation"] = {
            "sekunden": round(time.time() - start, 1),
            "fehler": {art: namen for art, namen in stats.get("fails", {}).items() if namen},
            "bilder": stats.get("fin_frame", {}).get(boxmesh.name),
            "koerper_kollisionen": stats.get("body_collisions", {}).get(boxmesh.name),
            "selbst_kollisionen": stats.get("self_collisions", {}).get(boxmesh.name),
        }
        if paths.g_sim.exists():
            schritt("Geometrie prüfen")
            ergebnis["drapiert"] = {"datei": str(paths.g_sim), **netz_pruefen(paths.g_sim),
                                    **drapierung_pruefen(paths.g_sim, ergebnis["uv_cm"], koerper)}
    ergebnis["koerper"] = str(koerper)
    ergebnis["koerper_angepasst"] = bool(eigen)

    (args.ziel / "ergebnis.json").write_text(json.dumps(ergebnis, ensure_ascii=False, indent=1))
    print("ERGEBNIS " + json.dumps(ergebnis, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
