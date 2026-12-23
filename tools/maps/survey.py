"""What a captured map is made of: each of the game's pictures, how much of it
there is and where; and the map from above with the run in red (top.png).

  python3 tools/maps/survey.py A01-Race-shape.data A01-Race-run.json
"""
import collections
import colorsys
import json
import struct
import sys

import numpy as np
from PIL import Image, ImageDraw

data = open(sys.argv[1], 'rb').read()
run = np.array(json.load(open(sys.argv[2])))
n = struct.unpack('<I', data[:4])[0]
start = 4 + n
by = collections.OrderedDict()
for m in json.loads(data[4:start]):
    if m['kind'] != 'visual':
        continue
    p = np.frombuffer(data, np.float32, m['count'] * 3, start + m['pos']).reshape(-1, 3)
    t = np.array(m['matrix']).reshape(4, 4).T
    p = p @ t[:3, :3].T + t[:3, 3]
    i = np.frombuffer(data, np.uint32, m['tris'] * 3, start + m['idx']).reshape(-1, 3)
    uv = np.frombuffer(data, np.float32, m['count'] * m['uvSize'], start + m['uv']).reshape(-1, m['uvSize']) if m['uv'] >= 0 else np.zeros((1, 2))
    by.setdefault(m['base'].replace('\\', '/').split('/')[-1], []).append((p[i], uv[i] if m['uv'] >= 0 else uv))
names = list(by)
faces = []
print(f'{"picture":34} tris    area  up   from -> to, uv')
for k, name in enumerate(names):
    t = np.concatenate([a for a, _ in by[name]])
    normal = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    area = np.linalg.norm(normal, axis=1) / 2
    u = np.concatenate([b.reshape(-1, b.shape[-1]) for _, b in by[name]])[:, :2]
    c = t.reshape(-1, 3)
    up = np.abs(normal[:, 1]).sum() / 2 / max(area.sum(), 1e-9)
    print(f'{name:34} {len(t):5} {area.sum():8.0f} {up:.2f} {c.min(0).round().tolist()} -> {c.max(0).round().tolist()}, {u.min(0).round(2).tolist()}..{u.max(0).round(2).tolist()}')
    if 'grass' in name.lower() or 'cloud' in name.lower():
        continue
    rgb = tuple(int(255 * v) for v in colorsys.hsv_to_rgb(k * 0.381 % 1, 0.7, 0.95))
    faces += [(f[:, 1].max(), f, rgb) for f in t]
road = run[:, 1:4]
low = road.min(0) - 120
size = (road.max(0) - low + 120)[[0, 2]].max()
scale = 1400 / size
image = Image.new('RGB', (1400, 1400), (20, 30, 20))
draw = ImageDraw.Draw(image)
at = lambda p: ((p[0] - low[0]) * scale, (p[2] - low[2]) * scale)
for y, f, rgb in sorted(faces, key=lambda x: x[0]):
    draw.polygon([at(p) for p in f], fill=tuple(int(c * (0.4 + 0.6 * min(1, max(0, y / 210)))) for c in rgb))
draw.line([at(p) for p in road], fill=(255, 0, 0), width=3)
image.save('top.png')
