/* What is painted across a road, as GLSL for its shader. */
import { vec } from './place';

/** `kind` at a place on the line; which way it is crossed; and the road's height there, since another may pass above or below. A grid place's is the car's front. */
export interface PaintedLine {
  kind: 'start' | 'checkpoint' | 'finish' | 'grid';
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
}

/** Chequers at the start and the finish, a line where a checkpoint counts, the car's place. Changes `paint` (0 to 1) and `ink` at `xz`; needs `v2World` and `v2Band`. */
export function paintedLines(lines: PaintedLine[]): string {
  return lines
    .map((l) => {
      /* p: how far past it, and to its side */
      const here = `
            vec2 away = xz - ${vec([l.x, l.z])};
            vec2 p = vec2(dot(away, ${vec([l.dx, l.dz])}), dot(away, ${vec([-l.dz, l.dx])}));
            float on = step(abs(v2World.y - ${l.y.toFixed(1)}), 8.0) * step(abs(p.y), 90.0);`;
      if (l.kind === 'checkpoint')
        return `{${here}
            float cp = v2Band(abs(p.x), -1.0, 0.45) * on;
            paint = max(paint, cp * 0.9); ink = mix(ink, vec3(0.95, 0.22, 0.07), cp);
          }`;
      if (l.kind === 'grid')
        return `{${here}
            vec2 g = vec2(p.x, abs(p.y));
            float box = max(v2Band(g.x, -0.3, 0.0) * step(g.y, 1.9), v2Band(g.y, 1.65, 1.9) * step(-2.3, g.x) * step(g.x, 0.0));
            paint = max(paint, box * 0.9 * on);
          }`;
      return `{${here}
            float a = mod(floor(p.x / 0.8) + floor(p.y / 0.8), 2.0);
            float in01 = v2Band(p.x, 0.0, ${l.kind === 'start' ? '3.2' : '4.0'}) * on;
            paint = mix(paint, 0.96, in01); ink = mix(ink, mix(vec3(0.015), vec3(0.82), a), in01);
          }`;
    })
    .join('\n          ');
}
