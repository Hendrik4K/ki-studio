"""Warp 1.0.0-beta.6 (GarmentCode-Fassung) für Python 3.14 und NumPy 2 – die drei kleinen Anpassungen des KI-Studios.

Aufruf:  python3 -I warp_garmentcode_py314.py ~/ki-studio/kleidung3d/venv/lib/python3.14/site-packages/warp
Vorher:  offizielles Rad warp_lang-1.0.0b6 installiert und die Python-Dateien und native/-Header aus
         maria-korosteleva/NvidiaWarp-GarmentCode (Commit 63baf6855efd) darübergelegt (siehe README, Abschnitt 7).
Ändert nur codegen.py, context.py und types.py; zweimal ausführen schadet nicht.
"""
import re
import sys
from pathlib import Path

SHIM = '\n# KI-Studio: Python 3.14 hat ast.Num, ast.Str, ast.NameConstant, ast.Ellipsis und Constant.n/.s entfernt.\n# Diese Warp-Fassung (1.0.0-beta.6 für GarmentCode) prüft Konstanten noch damit – Ersatz über den Wert.\nif not hasattr(ast, "Num"):\n    class _ConstantKind(type):\n        def __instancecheck__(cls, node):\n            return isinstance(node, ast.Constant) and cls._accepts(node.value)\n\n    class _Num(metaclass=_ConstantKind):\n        _accepts = staticmethod(lambda v: isinstance(v, (int, float, complex)) and not isinstance(v, bool))\n\n    class _Str(metaclass=_ConstantKind):\n        _accepts = staticmethod(lambda v: isinstance(v, str))\n\n    class _NameConstant(metaclass=_ConstantKind):\n        _accepts = staticmethod(lambda v: v is None or isinstance(v, bool))\n\n    class _Ellipsis(metaclass=_ConstantKind):\n        _accepts = staticmethod(lambda v: v is ...)\n\n    ast.Num, ast.Str, ast.NameConstant, ast.Ellipsis = _Num, _Str, _NameConstant, _Ellipsis\n    if not hasattr(ast.Constant, "n"):\n        ast.Constant.n = property(lambda self: self.value)\n        ast.Constant.s = property(lambda self: self.value)\n'

ANNOTATIONS = re.compile(r'(?m)^(?P<i>[ \t]*)if isinstance\(obj, type\):\n(?P<j>[ \t]*)return obj\.__dict__\.get\("__annotations__", \{\}\)')
NEW_ANNOTATIONS = (r'\g<i>if isinstance(obj, type):\n'
                   r'\g<j>if hasattr(inspect, "get_annotations"):  # KI-Studio: Python 3.14 legt sie nicht mehr in __dict__ ab (PEP 649)\n'
                   r'\g<j>    return inspect.get_annotations(obj)\n'
                   r'\g<j>return obj.__dict__.get("__annotations__", {})')
NUMPY2 = "  # KI-Studio: NumPy 2 – copy=False hieße „nie kopieren“"


def numpy2(text):
    return "".join(line.replace("copy=False", "copy=None").rstrip("\n") + NUMPY2 + "\n"
                   if "np.array(" in line and "copy=False" in line else line
                   for line in text.splitlines(keepends=True))


def patch(path, change):
    text = path.read_text(encoding="utf-8")
    new = change(text)
    if new != text:
        path.write_text(new, encoding="utf-8")
        print("angepasst:", path.name)
    else:
        print("schon angepasst:", path.name)


def codegen(text):
    if "_ConstantKind" not in text:
        text = text.replace("import ast\n", "import ast\n" + SHIM, 1)
    if "inspect.get_annotations(obj)" not in text:
        text = ANNOTATIONS.sub(NEW_ANNOTATIONS, text, count=1)
    return text


def context(text):
    if "inspect.get_annotations(obj)" not in text:
        text = ANNOTATIONS.sub(NEW_ANNOTATIONS, text, count=1)
    return numpy2(text)


warp = Path(sys.argv[1]).expanduser()
patch(warp / "codegen.py", codegen)
patch(warp / "context.py", context)
patch(warp / "types.py", numpy2)
