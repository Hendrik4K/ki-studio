"""KI-Studio Verbindung – lässt den Blender-Chat im KI-Studio Befehle in diesem Blender ausführen.

So kommt es in Blender:
  * dauerhaft: Bearbeiten › Einstellungen › Add-ons › ▾ (oben rechts) › „Von Datenträger installieren …“,
    diese Datei wählen und den Haken bei „KI-Studio Verbindung“ setzen;
  * nur für diesmal: im KI-Studio auf „Blender mit Verbindung starten“ klicken
    (das startet „blender --python ki_studio_blender.py“).

Sicherheit: Es hört nur auf diesem PC (127.0.0.1, Port 9877) und nimmt nur Aufträge mit dem Schlüssel an,
den die KI-Studio-Brücke in ~/ki-studio/blender/schluessel.txt ablegt. Jeder Befehl ist ein eigener
Rückgängig-Schritt (Strg+Z). In der 3D-Ansicht zeigt die Seitenleiste (N) unter „KI-Studio“, ob die
Verbindung steht.
"""

bl_info = {
    "name": "KI-Studio Verbindung",
    "author": "KI-Studio",
    "version": (1, 0, 0),
    "blender": (4, 2, 0),
    "location": "3D-Ansicht › Seitenleiste (N) › KI-Studio",
    "description": "Der Blender-Chat im KI-Studio baut hier – nur von diesem PC aus",
    "category": "System",
}

import contextlib
import io
import json
import os
import queue
import socket
import sys
import threading
import traceback

import bpy

PORT = 9877
TOKEN_FILE = os.path.join(os.path.expanduser("~"), "ki-studio", "blender", "schluessel.txt")
MAX_REQUEST = 2_000_000

_jobs = queue.Queue()
_state = {"server": None, "socket": None, "running": False, "fehler": "", "zuletzt": ""}


def _token():
    try:
        with open(TOKEN_FILE, encoding="utf-8") as fh:
            return fh.read().strip()
    except OSError:
        return ""


def _scene():
    objects = list(bpy.context.scene.objects)
    return {
        "szene": bpy.context.scene.name,
        "datei": bpy.data.filepath or "(nicht gespeichert)",
        # ungespeicherte Änderungen? Nur bei „hallo“ verlässlich – jeder Befehl legt einen Rückgängig-Schritt an,
        # und der markiert die Datei als geändert. Text zu 3D ersetzt eine fremde Datei nur, wenn hier False steht.
        "geaendert": bpy.data.is_dirty,
        "anzahl": len(objects),
        "objekte": [
            {"name": o.name, "typ": o.type, "ort": [round(v, 2) for v in o.location],
             "groesse": [round(v, 2) for v in o.dimensions]}
            for o in objects[:80]
        ],
    }


# was ein abgebrochener Befehl neu angelegt hat, wird wieder entfernt
_COLLECTIONS = ("objects", "meshes", "materials", "curves", "lights", "cameras", "node_groups", "images")


def _snapshot():
    return {name: set(getattr(bpy.data, name).keys()) for name in _COLLECTIONS}


def _clean_up(before):
    for name in _COLLECTIONS:
        data = getattr(bpy.data, name)
        for key in set(data.keys()) - before[name]:
            try:
                data.remove(data[key])
            except (ReferenceError, RuntimeError, KeyError):
                pass


def _undo_step(message):
    try:
        bpy.ops.ed.undo_push(message=message)
    except RuntimeError:  # ohne passendes Fenster gibt es keinen Rückgängig-Schritt – dann eben ohne
        pass


def _remove_default_cube():
    """Der Würfel einer neuen Blender-Datei, solange niemand ihn angefasst hat: weg, sobald ein
    Modell kommt – er stünde sonst mitten im Ergebnis."""
    cube = bpy.data.objects.get("Cube")
    if not cube or cube.type != "MESH" or cube.data.name != "Cube" or len(cube.data.vertices) != 8:
        return
    if cube.modifiers or cube.parent or cube.children:
        return
    if any(abs(v) > 1e-4 for v in (*cube.location, *cube.rotation_euler)):
        return
    if any(abs(v - 2.0) > 1e-4 for v in cube.dimensions):
        return
    mesh = cube.data
    bpy.data.objects.remove(cube)
    if mesh.users == 0:
        bpy.data.meshes.remove(mesh)


def _import(path):
    _remove_default_cube()
    lower = path.lower()
    if lower.endswith((".glb", ".gltf")):
        bpy.ops.import_scene.gltf(filepath=path)
    elif lower.endswith(".bvh"):
        bpy.ops.import_anim.bvh(filepath=path, update_scene_fps=True, update_scene_duration=True)
    elif lower.endswith(".fbx"):
        bpy.ops.import_scene.fbx(filepath=path)
    elif lower.endswith(".obj"):
        bpy.ops.wm.obj_import(filepath=path)
    else:
        raise ValueError("Dieses Dateiformat kann ich nicht laden: " + os.path.basename(path))


# --- Bausteine für den Chat: das Sprachmodell sagt Maße und Unterkante, das Rechnen passiert hier --------
FARBEN = {"rot": (0.8, 0.05, 0.04), "grün": (0.1, 0.55, 0.15), "blau": (0.05, 0.2, 0.8), "gelb": (0.95, 0.8, 0.1),
          "orange": (0.95, 0.4, 0.05), "weiß": (0.9, 0.9, 0.9), "schwarz": (0.02, 0.02, 0.02),
          "grau": (0.4, 0.4, 0.4), "holz": (0.45, 0.28, 0.14), "braun": (0.3, 0.17, 0.08),
          "metall": (0.7, 0.7, 0.72), "gold": (0.85, 0.65, 0.2), "glas": (0.8, 0.9, 1.0), "rosa": (0.95, 0.5, 0.65),
          "lila": (0.45, 0.15, 0.7), "beige": (0.85, 0.75, 0.6), "stein": (0.5, 0.48, 0.45)}


def material(obj, farbe="grau", rau=0.5, metall=0.0):
    """Farbe (Name wie „holz“ oder (r, g, b) von 0 bis 1) als Material an das Objekt."""
    rgb = FARBEN.get(farbe, (0.5, 0.5, 0.5)) if isinstance(farbe, str) else tuple(farbe)[:3]
    if isinstance(farbe, str) and farbe in ("metall", "gold") and metall == 0.0:
        metall, rau = 1.0, 0.3
    mat = bpy.data.materials.new(f"{obj.name} Material")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*rgb, 1)
        bsdf.inputs["Roughness"].default_value = rau
        bsdf.inputs["Metallic"].default_value = metall
    mat.diffuse_color = (*rgb, 1)
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    return obj


def _place(obj, x, y, unten, hoehe, farbe):
    obj.location = (x, y, unten + hoehe / 2)
    if farbe is not None:
        material(obj, farbe)
    return obj


def kasten(name, breite, tiefe, hoehe, x=0.0, y=0.0, unten=0.0, farbe=None):
    """Quader Breite (X) × Tiefe (Y) × Höhe (Z) in Metern; „unten“ ist die Höhe seiner Unterkante."""
    bpy.ops.mesh.primitive_cube_add(size=1)
    obj = bpy.context.active_object
    obj.name = obj.data.name = name
    obj.scale = (breite, tiefe, hoehe)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return _place(obj, x, y, unten, hoehe, farbe)


def zylinder(name, radius, hoehe, x=0.0, y=0.0, unten=0.0, farbe=None):
    bpy.ops.mesh.primitive_cylinder_add(radius=radius, depth=hoehe, vertices=32)
    obj = bpy.context.active_object
    obj.name = obj.data.name = name
    return _place(obj, x, y, unten, hoehe, farbe)


def kugel(name, radius, x=0.0, y=0.0, unten=0.0, farbe=None):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=radius, segments=32, ring_count=16)
    obj = bpy.context.active_object
    obj.name = obj.data.name = name
    bpy.ops.object.shade_smooth()
    return _place(obj, x, y, unten, radius * 2, farbe)


def _bounds(objects):
    from mathutils import Vector
    bpy.context.view_layer.update()  # neue Positionen erst nachrechnen lassen, sonst stimmen die Ecken nicht
    corners = [o.matrix_world @ Vector(c) for o in objects if o.type == "MESH" for c in o.bound_box]
    return corners


def oben(obj):
    """Höhe der Oberkante eines Objekts (z. B. um etwas daraufzustellen: unten=oben(platte))."""
    corners = _bounds([obj, *obj.children_recursive])
    return max(c.z for c in corners) if corners else obj.location.z


def frei(breite=1.0):
    """X-Position für etwas Neues der Breite „breite“, rechts neben allem, was schon in der Szene steht."""
    corners = _bounds(bpy.context.scene.objects)
    return (max(c.x for c in corners) + 0.5 + breite / 2) if corners else 0.0


def beine(name, unter, radius=0.035, einzug=0.06, farbe=None):
    """Vier Beine vom Boden bis zur Unterkante von „unter“, an dessen Ecken (um „einzug“ nach innen)."""
    corners = _bounds([unter])
    low_x, high_x = min(c.x for c in corners), max(c.x for c in corners)
    low_y, high_y = min(c.y for c in corners), max(c.y for c in corners)
    bottom = min(c.z for c in corners)
    inset = einzug + radius
    spots = [(low_x + inset, low_y + inset), (high_x - inset, low_y + inset),
             (low_x + inset, high_y - inset), (high_x - inset, high_y - inset)]
    return [zylinder(f"{name} {i + 1}", radius, bottom, x=x, y=y, farbe=farbe) for i, (x, y) in enumerate(spots)]


def gruppe(name, teile):
    """Teile unter einem leeren Objekt zusammenfassen – dann lassen sie sich als Ganzes bewegen."""
    leer = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(leer)
    xs = [t.location.x for t in teile] or [0.0]
    ys = [t.location.y for t in teile] or [0.0]
    leer.location = (sum(xs) / len(xs), sum(ys) / len(ys), 0.0)
    bpy.context.view_layer.update()
    for teil in teile:  # die Teile bleiben, wo sie sind
        teil.parent = leer
        teil.matrix_parent_inverse = leer.matrix_world.inverted()
    return leer


BAUSTEINE = {"material": material, "kasten": kasten, "zylinder": zylinder, "kugel": kugel, "oben": oben,
             "frei": frei, "gruppe": gruppe, "beine": beine, "FARBEN": FARBEN}


def _handle(request):
    """Läuft im Hauptfaden von Blender (über einen Timer) – nur dort darf bpy etwas ändern."""
    command = request.get("befehl")
    if command == "hallo":
        return {"ok": True, "version": bpy.app.version_string, **_scene()}
    if command == "import":
        _undo_step("KI-Studio: laden")
        _import(str(request.get("pfad") or ""))
        _state["zuletzt"] = "geladen: " + os.path.basename(str(request.get("pfad")))
        return {"ok": True, **_scene()}
    if command == "code":
        code = str(request.get("code") or "")
        output = io.StringIO()
        _undo_step("KI-Studio: vorher")
        before = _snapshot()
        # die Bausteine fügen Objekte hinzu – das geht nur im Objektmodus, nicht mitten im Bearbeiten
        if bpy.context.object and bpy.context.object.mode != "OBJECT":
            bpy.ops.object.mode_set(mode="OBJECT")
        try:
            with contextlib.redirect_stdout(output):
                exec(compile(code, "<KI-Studio>", "exec"), {"bpy": bpy, "__name__": "__ki_studio__", **BAUSTEINE})
            # etwas Neues gebaut, der Standardwürfel war nicht gemeint: der Würfel geht
            if "Cube" not in code and set(bpy.data.objects.keys()) - before["objects"]:
                _remove_default_cube()
            _undo_step("KI-Studio: Befehl")
            _state["zuletzt"] = "Befehl ausgeführt"
            return {"ok": True, "ausgabe": output.getvalue()[-4000:], **_scene()}
        except Exception:  # noqa: BLE001 – der Fehler geht zurück an das Sprachmodell
            _clean_up(before)  # nichts Halbfertiges liegen lassen
            _state["zuletzt"] = "Befehl mit Fehler"
            return {"ok": False, "ausgabe": output.getvalue()[-2000:], "fehler": traceback.format_exc()[-3000:],
                    **_scene()}
    return {"ok": False, "fehler": "Unbekannter Befehl"}


def _pump():
    while True:
        try:
            request, done, holder = _jobs.get_nowait()
        except queue.Empty:
            break
        try:
            holder.update(_handle(request))
        except Exception:  # noqa: BLE001
            holder.update({"ok": False, "fehler": traceback.format_exc()[-3000:]})
        done.set()
    for window in bpy.context.window_manager.windows:
        for area in window.screen.areas:
            if area.type == "VIEW_3D":
                area.tag_redraw()
    return 0.1 if _state["running"] else None


def _serve(sock):
    while _state["running"]:
        try:
            conn, _ = sock.accept()
        except OSError:
            break
        with conn:
            conn.settimeout(10)
            data = b""
            try:
                while not data.endswith(b"\n") and len(data) < MAX_REQUEST:
                    chunk = conn.recv(65536)
                    if not chunk:
                        break
                    data += chunk
                request = json.loads(data or b"{}")
            except (OSError, ValueError):
                continue
            token = _token()
            if not token or request.get("schluessel") != token:
                answer = {"ok": False, "fehler": "Falscher Schlüssel – ist das wirklich das KI-Studio?"}
            else:
                done, holder = threading.Event(), {}
                _jobs.put((request, done, holder))
                answer = holder if done.wait(300) else {"ok": False, "fehler": "Blender hat nicht geantwortet."}
            try:
                conn.settimeout(30)
                conn.sendall((json.dumps(answer) + "\n").encode())
            except OSError:
                pass


def start():
    if _state["running"]:
        return
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind(("127.0.0.1", PORT))
    except OSError:
        sock.close()
        _state["fehler"] = f"Port {PORT} ist belegt – läuft schon ein Blender mit der Verbindung?"
        return
    sock.listen(4)
    _state.update(running=True, socket=sock, fehler="")
    _state["server"] = threading.Thread(target=_serve, args=(sock,), daemon=True)
    _state["server"].start()
    if not bpy.app.timers.is_registered(_pump):
        bpy.app.timers.register(_pump, first_interval=0.1, persistent=True)


def stop():
    _state["running"] = False
    if _state["socket"]:
        try:
            _state["socket"].close()
        except OSError:
            pass
    _state["socket"] = None


class KISTUDIO_OT_toggle(bpy.types.Operator):
    bl_idname = "kistudio.toggle"
    bl_label = "Verbindung ein/aus"
    bl_description = "Die Verbindung zum KI-Studio ein- oder ausschalten"

    def execute(self, context):
        stop() if _state["running"] else start()
        return {"FINISHED"}


class KISTUDIO_PT_panel(bpy.types.Panel):
    bl_label = "KI-Studio"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "KI-Studio"

    def draw(self, context):
        layout = self.layout
        if _state["running"]:
            layout.label(text="Verbunden – wartet auf den Chat", icon="CHECKMARK")
        else:
            layout.label(text=_state["fehler"] or "Verbindung ist aus", icon="ERROR")
        if _state["zuletzt"]:
            layout.label(text="Zuletzt: " + _state["zuletzt"])
        layout.operator("kistudio.toggle", text="Ausschalten" if _state["running"] else "Einschalten")


CLASSES = (KISTUDIO_OT_toggle, KISTUDIO_PT_panel)


def register():
    for cls in CLASSES:
        try:
            bpy.utils.register_class(cls)
        except ValueError:  # schon registriert (Add-on und Startskript zugleich)
            pass
    start()


def unregister():
    stop()
    for cls in reversed(CLASSES):
        try:
            bpy.utils.unregister_class(cls)
        except RuntimeError:
            pass


if __name__ == "__main__":
    # „blender --python ki_studio_blender.py [-- datei.glb]“: Verbindung für diese Sitzung, Datei gleich laden
    register()
    extra = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    for path in extra:
        if os.path.isfile(path):
            try:
                _import(path)
            except Exception:  # noqa: BLE001
                traceback.print_exc()
