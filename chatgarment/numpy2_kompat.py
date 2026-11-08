"""GarmentCodeRC ist für NumPy 1 geschrieben; dieses Python hat NumPy 2.
NumPy 2 rechnet np.cross nicht mehr für 2D-Vektoren – NumPy 1 gab dafür die z-Komponente zurück."""
import numpy as np

_cross = np.cross


def _cross_2d(a, b, *args, **kwargs):
    a, b = np.asarray(a), np.asarray(b)
    if not args and not kwargs and a.shape[-1:] == (2,) and b.shape[-1:] == (2,):
        return a[..., 0] * b[..., 1] - a[..., 1] * b[..., 0]
    return _cross(a, b, *args, **kwargs)


np.cross = _cross_2d
