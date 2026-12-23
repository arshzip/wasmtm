"""Makes the POINTS of a map's place.ts (packages/web/src/look/maps/) from a captured run.

  python3 tools/maps/line.py A01-Race-run.json
"""
import json
import sys

import numpy as np

run = np.array(json.load(open(sys.argv[1])))
moving = np.r_[True, np.linalg.norm(np.diff(run[:, 1:4], axis=0), axis=1) > 1e-3]
p = run[moving][:, 1:4]
along = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
steps = np.arange(0, along[-1], 9.0)
q = np.stack([np.interp(steps, along, p[:, k]) for k in range(3)], axis=1)
for _ in range(3):
    q[1:-1] = (q[:-2] + 2 * q[1:-1] + q[2:]) / 4
print('const POINTS = [')
for i in range(0, len(q), 6):
    print('  ' + ', '.join(f'{v:.1f}' for row in q[i : i + 6] for v in row) + ',')
print('];')
print(f'// {len(q)} points, {along[-1]:.0f} m', file=sys.stderr)
