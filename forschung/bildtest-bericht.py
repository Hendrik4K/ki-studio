#!/usr/bin/env python3
"""Aus den Rohdaten des Bildtests (bildtest-ergebnisse.json) und der Bewertung (bildtest-bewertung.json)
eine Galerie als PDF bauen: Titelseite, Ergebnis, Benchmark-Raster, Demo-Galerie, Werkzeuge vorher/nachher
und alle Messwerte. HTML mit eingebetteten, verkleinerten Bildern → PDF über Google Chrome (headless).

Aufruf: python3 -I ~/ki-studio/forschung/bildtest-bericht.py ZIEL.pdf            (Benchmark & Demo-Galerie)
        python3 -I ~/ki-studio/forschung/bildtest-bericht.py ZIEL.pdf premium    (Premium-Galerie)
"""
import base64
import html
import io
import json
import os
import subprocess
import sys
import tempfile
import urllib.request

from PIL import Image

DIR = os.path.dirname(os.path.abspath(__file__))
ROH = json.load(open(os.path.join(DIR, "bildtest-ergebnisse.json")))
BEW = json.load(open(os.path.join(DIR, "bildtest-bewertung.json")))
sys.path.insert(0, os.path.dirname(DIR))
import bildtest  # noqa: E402  (Motive, Titel und Prompts)

E = html.escape
_cache = {}


def bild(url, kante=900, schachbrett=False):
    """Bild von der Brücke holen, verkleinern, als JPEG (bzw. PNG bei Transparenz) einbetten."""
    if url in _cache:
        return _cache[url]
    req = urllib.request.Request(url, headers={"Authorization": "bildtest"})
    raw = urllib.request.urlopen(req, timeout=120).read()
    im = Image.open(io.BytesIO(raw))
    im.thumbnail((kante, kante))
    out = io.BytesIO()
    if im.mode in ("RGBA", "LA") and schachbrett:
        im.convert("RGBA").save(out, "PNG", optimize=True)
        typ = "png"
    else:
        im.convert("RGB").save(out, "JPEG", quality=82)
        typ = "jpeg"
    _cache[url] = f"data:image/{typ};base64,{base64.b64encode(out.getvalue()).decode()}"
    return _cache[url]


def kurz(label):
    return label.replace(" (lokal)", "").split(" · ")[-1] if " · " in label else label.replace(" (lokal)", "")


def sek(r):
    return f"{r.get('sekunden', 0):.0f} s"


def groesse(r):
    b = r.get("bild") or {}
    return f"{b['breite']}×{b['hoehe']}" if "breite" in b else ""


def note(key):
    return BEW.get("bilder", {}).get(key, "")


def by(teil):
    return {r["key"]: r for r in ROH if r["teil"] == teil}


def figur(r, gross=False, transparent=False):
    if r.get("status") != "fertig":
        return f'<div class="leer">{E(r.get("status", ""))}<br><small>{E(r.get("fehler", ""))[:160]}</small></div>'
    src = bild(r["urls"][0], 1400 if gross else 900, transparent)
    b = r.get("bild") or {}
    # Hochformat ganz zeigen (Plakate, Porträts) – im Raster würde sonst oben und unten abgeschnitten
    cls = ("schach " if transparent else "") + ("hoch" if b.get("hoehe", 0) > b.get("breite", 1) else "")
    return f'<img class="{cls}" src="{src}" alt="{E(r["titel"])}">'


def adressen_aller():
    """„b:schlüssel“, „g:…“, „p:…“ → fertiges Ergebnis (wie adressen_aus in bildtest.py)."""
    vorsilben = {"benchmark": "b:", "galerie": "g:", "premium": "p:"}
    return {vorsilben[r["teil"]] + r["key"]: r for r in ROH
            if r["teil"] in vorsilben and r.get("status") == "fertig" and r.get("urls")}


def paar(r, titel, quelle, vorlagen, prompt, notiz):
    """Werkzeug: vorher → nachher."""
    adressen = adressen_aller()
    q = adressen.get(quelle)
    vor = "".join(f'<div class="klein">{figur(adressen[v])}<small>Vorlage</small></div>'
                  for v in vorlagen if v in adressen)
    transparent = (r.get("bild") or {}).get("durchsichtig", False)
    return f"""<div class="paar"><h3>{E(titel)}</h3>
      <p class="prompt">{E(kurz(r['label']))}{' · „' + E(prompt) + '“' if prompt else ''}</p>
      <div class="vn"><div class="vorher">{figur(q) if q else ''}<small>vorher</small>{vor}</div>
      <div class="pfeil">→</div><div class="nachher">{figur(r, transparent=transparent)}
      <small>nachher · {groesse(r)} · {sek(r)}</small></div></div>
      <p class="notiz">{E(notiz)}</p></div>"""


def messtabelle(laeufe, hinweis):
    zeilen = []
    for r in laeufe:
        b = r.get("bild") or {}
        befund = "; ".join(b.get("befund") or []) or r.get("fehler", "") or "ok"
        zeilen.append(f"<tr><td>{E(r['teil'])}</td><td>{E(r['titel'])}</td><td>{E(kurz(r.get('label', '')))}</td>"
                      f"<td>{E(r.get('status', ''))}</td><td class='zahl'>{sek(r)}</td>"
                      f"<td class='zahl'>{r.get('vram_gb') or '–'}</td><td class='zahl'>{groesse(r)}</td>"
                      f"<td>{E(befund)}</td></tr>")
    out = []
    for start in range(0, len(zeilen), 34):
        kopf = "<h2>Alle Aufträge und Messwerte</h2>" if start == 0 else ""
        out.append(f"""<section>{kopf}<table class="mess"><tr><th>Teil</th><th>Motiv</th><th>Modell</th>
          <th>Status</th><th>Dauer</th><th>VRAM GB</th><th>Größe</th><th>Prüfung</th></tr>
          {''.join(zeilen[start:start + 34])}</table>
          {'<p class="hinweis">' + E(hinweis) + '</p>' if start + 34 >= len(zeilen) else ''}</section>""")
    return out


def premium_seiten():
    pr, pw = by("premium"), by("premiumwerkzeuge")
    P = BEW.get("premium", {})
    laeufe = [r for r in ROH if r["teil"] in ("premium", "premiumwerkzeuge")]
    fertig = [r for r in laeufe if r.get("status") == "fertig"]
    ausschuss = [r for r in ROH if r["teil"] == "ausschuss"]
    out = []
    mosaik = "".join(f'<div class="m">{figur(pr[k])}</div>' for k in P.get("titelbilder", []) if k in pr)
    out.append(f"""<section class="titel">
      <div class="mosaik">{mosaik}</div>
      <div class="titeltext">
        <p class="kicker">KI-Studio · Bild-Bereich · {E(bildtest.HEUTE)}</p>
        <h1>Premium-Galerie<br>2026</h1>
        <p class="lead">{E(P.get("untertitel", ""))}</p>
        <p class="zahlen"><b>{len(fertig)}</b> Ergebnisse · jedes Modell bei seiner Stärke ·
        {len(ausschuss)} Bilder neu gerechnet · alles lokal auf der RX 7800 XT (16 GB)</p>
      </div></section>""")
    punkte = "".join(f"<li>{p}</li>" for p in P.get("ergebnis", []))
    if punkte:
        out.append(f"<section><h2>Welches Modell wofür</h2><ul class='punkte'>{punkte}</ul></section>")
    gruppen = {}
    for schluessel, titel, modell, seite, gruppe, prompt, einst in bildtest.PREMIUM:
        if schluessel in pr:
            gruppen.setdefault(gruppe, []).append(pr[schluessel])
    for gruppe, laeufe_gruppe in gruppen.items():
        for start in range(0, len(laeufe_gruppe), 6):
            karten = "".join(f"""<figure>{figur(r, gross=True)}<figcaption><b>{E(r['titel'])}</b>
              {E(kurz(r['label']))} · {E(r['einstellungen'].get('resolution', ''))} · {groesse(r)} · {sek(r)}
              <span>{E(note('p:' + r['key']))}</span></figcaption></figure>""" for r in laeufe_gruppe[start:start + 6])
            kopf = E(gruppe) + (" (weiter)" if start else "")
            out.append(f"<section><h2>{kopf}</h2><div class='premium'>{karten}</div></section>")
    paare = [paar(pw[k], titel, quelle, vorlagen, prompt, note("pw:" + k))
             for k, titel, modell, quelle, vorlagen, prompt, einst in bildtest.PREMIUM_WERKZEUGE if k in pw]
    for start in range(0, len(paare), 4):
        kopf = "Werkzeuge an den Premium-Bildern" + (" (weiter)" if start else "")
        out.append(f"<section><h2>{kopf}</h2><div class='paare'>{''.join(paare[start:start + 4])}</div></section>")
    out += messtabelle(laeufe, P.get("methode", ""))
    return out


def seiten():
    bench, gal, wz = by("benchmark"), by("galerie"), by("werkzeuge")
    alle = [r for r in ROH if r["teil"] in bildtest.STANDARD_TEILE]
    fertig = [r for r in alle if r.get("status") == "fertig"]
    out = []

    # Titelseite – ein Mosaik aus den schönsten Galeriebildern
    titelbilder = [gal[k] for k in BEW.get("titelbilder", []) if k in gal and gal[k].get("status") == "fertig"][:6]
    mosaik = "".join(f'<div class="m">{figur(r)}</div>' for r in titelbilder)
    out.append(f"""<section class="titel">
      <div class="mosaik">{mosaik}</div>
      <div class="titeltext">
        <p class="kicker">KI-Studio · Bild-Bereich · {E(bildtest.HEUTE)}</p>
        <h1>Bild-Benchmark<br>&amp; Demo-Galerie 2026</h1>
        <p class="lead">{E(BEW.get("untertitel", ""))}</p>
        <p class="zahlen"><b>{len(fertig)}</b> Bilder · <b>4</b> Bildmodelle · <b>7</b> Werkzeuge mit
        <b>{len(set(r["modell"] for r in alle if r["teil"] == "werkzeuge" and "-tool-" in r["modell"]))}</b>
        KI-Modell-Varianten · alles lokal auf der
        RX 7800 XT (16 GB)</p>
      </div></section>""")

    # Ergebnis in Kürze
    punkte = "".join(f"<li>{p}</li>" for p in BEW.get("ergebnis", []))
    befunde = "".join(f"<li>{p}</li>" for p in BEW.get("befunde", []))
    out.append(f"""<section><h2>Das Ergebnis in Kürze</h2><ul class="punkte">{punkte}</ul>
      {"<h3>Auffälligkeiten und Fehler</h3><ul class='punkte'>" + befunde + "</ul>" if befunde else ""}
      </section>""")

    # Rangliste der Modelle
    if BEW.get("rangliste"):
        zeilen = "".join(f"<tr><td class='platz'>{i}</td><td><b>{E(m['modell'])}</b></td><td>{E(m['staerke'])}</td>"
                         f"<td>{E(m['schwaeche'])}</td><td class='zahl'>{E(m['zeit'])}</td></tr>"
                         for i, m in enumerate(BEW["rangliste"], 1))
        out.append(f"""<section><h2>Die vier Bildmodelle im Vergleich</h2>
          <p class="hinweis">Gleiche zehn Motive, gleicher Seed, jeweils die Vorgaben des Studios (1 MP).</p>
          <table class="rang"><tr><th></th><th>Modell</th><th>Stärken</th><th>Schwächen</th><th>Zeit/Bild</th></tr>
          {zeilen}</table></section>""")

    # Benchmark-Raster: je Motiv eine Zeile mit vier Modellen
    modelle = list(bildtest.MODELLE)
    for start in range(0, len(bildtest.BENCHMARK), 2):
        bloecke = []
        for schluessel, titel, seite, prueft, prompt in bildtest.BENCHMARK[start:start + 2]:
            zellen = []
            for m in modelle:
                r = bench.get(f"{schluessel}:{m}")
                if not r:
                    continue
                sieger = BEW.get("sieger", {}).get(schluessel) == m
                zellen.append(f"""<figure class="{'sieger' if sieger else ''}">{figur(r)}
                  <figcaption><b>{E(kurz(r['label']))}</b>{' ★' if sieger else ''} · {sek(r)}
                  <span>{E(note(r['key']))}</span></figcaption></figure>""")
            bloecke.append(f"""<div class="motiv"><h3>{E(titel)} <small>– prüft {E(prueft)}</small></h3>
              <p class="prompt">{E(prompt)}</p><div class="raster4">{''.join(zellen)}</div></div>""")
        kopf = "<h2>Benchmark: ein Motiv, vier Modelle</h2>" if start == 0 else ""
        out.append(f"<section>{kopf}{''.join(bloecke)}</section>")

    # Demo-Galerie: alle Motive hintereinander, zwölf je Seite, die Gruppe steht über jedem Bild
    karten = []
    for schluessel, titel, modell, seite, gruppe, prompt in bildtest.GALERIE:
        r = gal.get(schluessel)
        if not r:
            continue
        karten.append(f"""<figure>{figur(r)}<figcaption><i>{E(gruppe)}</i><b>{E(r['titel'])}</b>
          {E(kurz(r['label']))} · {E(r['einstellungen'].get('resolution', ''))} · {sek(r)}
          <span>{E(note(schluessel))}</span></figcaption></figure>""")
    for start in range(0, len(karten), 12):
        kopf = "Demo-Galerie" + (" (weiter)" if start else f" – {len(karten)} Motive, je auf dem passenden Modell")
        out.append(f"<section><h2>{kopf}</h2><div class='galerie'>{''.join(karten[start:start + 12])}</div></section>")

    # Werkzeuge: vorher → nachher
    paare = [paar(wz[k], titel, quelle, vorlagen, prompt, note("w:" + k))
             for k, titel, modell, quelle, vorlagen, prompt, einst in bildtest.WERKZEUGTEST if k in wz]
    for start in range(0, len(paare), 4):
        kopf = "Werkzeuge: vorher → nachher" + (" (weiter)" if start else "")
        out.append(f"<section><h2>{kopf}</h2><div class='paare'>{''.join(paare[start:start + 4])}</div></section>")

    # alle Messwerte
    out += messtabelle(alle, BEW.get("methode", ""))
    return out


CSS = """
@page { size: A4 landscape; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: 'Noto Sans', sans-serif; color: #e9e9ea; background: #0d0d0f; font-size: 10.5px; }
section { width: 297mm; height: 210mm; padding: 13mm 15mm; page-break-after: always; overflow: hidden;
  background: radial-gradient(circle at 100% 0%, #1b2410 0%, #0d0d0f 45%); position: relative; }
h1 { font-size: 46px; line-height: 1.02; margin: 6px 0 14px; letter-spacing: -1.5px; }
h2 { font-size: 21px; margin: 0 0 10px; letter-spacing: -0.4px; color: #d4ff3a; }
h2.weiter { color: #8a8a8f; font-size: 15px; }
h3 { font-size: 12.5px; margin: 0 0 3px; }
h3 small { font-weight: 400; color: #8a8a8f; }
.prompt { color: #8a8a8f; margin: 0 0 6px; font-size: 9px; line-height: 1.35; max-height: 25px; overflow: hidden; }
.titel { display: grid; grid-template-columns: 1.15fr 1fr; gap: 12mm; align-items: center; }
.mosaik { display: grid; grid-template-columns: 1fr 1fr 1fr; grid-auto-rows: 58mm; gap: 3mm; height: 180mm; }
.mosaik .m:nth-child(1) { grid-column: span 2; } .mosaik .m:nth-child(4) { grid-column: span 2; }
.mosaik .m { height: 100%; overflow: hidden; border-radius: 10px; }
.mosaik img { width: 100%; height: 100%; object-fit: cover; display: block; }
.kicker { color: #d4ff3a; text-transform: uppercase; letter-spacing: 2px; font-size: 10px; margin: 0; }
.lead { font-size: 14px; line-height: 1.5; color: #c9c9cc; }
.zahlen { color: #8a8a8f; font-size: 11.5px; line-height: 1.6; } .zahlen b { color: #fff; }
ul.punkte { font-size: 12.5px; line-height: 1.55; padding-left: 18px; columns: 2; column-gap: 12mm; }
ul.punkte li { margin-bottom: 7px; break-inside: avoid; }
.hinweis { color: #8a8a8f; font-size: 9.5px; }
table { border-collapse: collapse; width: 100%; }
.rang td, .rang th { padding: 9px 8px; border-bottom: 1px solid #26262b; vertical-align: top; font-size: 11.5px; text-align: left; }
.rang .platz { color: #d4ff3a; font-size: 22px; font-weight: 700; width: 30px; }
.zahl { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.motiv { margin-bottom: 7mm; }
.raster4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; }
.raster4 figure { margin: 0; } .raster4 img, .raster4 .leer { width: 100%; height: 56mm; object-fit: contain; background: #050506; border-radius: 7px; }
figure.sieger img { outline: 2px solid #d4ff3a; }
figcaption { font-size: 9px; color: #b9b9bd; margin-top: 3px; line-height: 1.3; }
figcaption span { display: block; color: #8a8a8f; }
.galerie { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5mm 4mm; }
.galerie figure { margin: 0; } .galerie img, .galerie .leer { width: 100%; height: 41mm; object-fit: cover; border-radius: 8px; }
.premium { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6mm 5mm; }
.premium figure { margin: 0; } .premium img, .premium .leer { width: 100%; height: 70mm; object-fit: cover; border-radius: 10px; }
.premium figcaption b { display: block; color: #fff; font-size: 11.5px; margin-bottom: 1px; }
.premium img.hoch, .galerie img.hoch { object-fit: contain; background: #050506; }
.galerie figcaption i { display: block; font-style: normal; color: #d4ff3a; font-size: 8px; text-transform: uppercase; letter-spacing: 1px; }
.galerie figcaption b { display: block; color: #fff; font-size: 10.5px; }
.leer { background: #2a1214; color: #ff8a8a; display: flex; flex-direction: column; align-items: center; justify-content: center;
  text-align: center; padding: 8px; border-radius: 7px; }
.paare { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm 9mm; }
.paar { min-width: 0; }
.vn { display: grid; grid-template-columns: 1fr 14px 1fr; gap: 3mm; align-items: center; }
.vorher, .nachher { display: flex; gap: 3mm; align-items: flex-end; position: relative; }
.vorher > img, .nachher > img, .vn .leer { height: 58mm; width: 100%; object-fit: contain; background: #050506; border-radius: 7px; }
.vorher:has(.klein) > img { width: 70%; }
.klein img { height: 26mm; width: auto; border-radius: 5px; } .klein { display: flex; flex-direction: column; flex-shrink: 0; }
.vn small { position: absolute; left: 6px; bottom: 5px; background: #000a; padding: 1px 6px; border-radius: 4px; font-size: 8.5px; }
.klein small { position: static; }
.pfeil { color: #d4ff3a; font-size: 20px; text-align: center; }
.notiz { color: #b9b9bd; margin: 3px 0 0; font-size: 9.5px; }
img.schach { background: repeating-conic-gradient(#3a3a3f 0% 25%, #24242a 0% 50%) 50% / 14px 14px; }
.mess td, .mess th { padding: 2.6px 5px; border-bottom: 1px solid #222227; font-size: 8.8px; text-align: left; }
.mess th { color: #8a8a8f; font-weight: 600; }
"""


def main():
    ziel = sys.argv[1]
    inhalt = premium_seiten() if "premium" in sys.argv[2:] else seiten()
    doc = f"<!doctype html><html lang='de'><meta charset='utf-8'><style>{CSS}</style><body>{''.join(inhalt)}</body></html>"
    with tempfile.TemporaryDirectory() as tmp:
        quelle = os.path.join(tmp, "bericht.html")
        with open(quelle, "w") as fh:
            fh.write(doc)
        subprocess.run(["google-chrome", "--headless=new", "--disable-gpu", "--no-pdf-header-footer",
                        f"--user-data-dir={tmp}/profil", f"--print-to-pdf={ziel}", "file://" + quelle],
                       check=True, capture_output=True, timeout=300)
    print(ziel)


if __name__ == "__main__":
    main()
