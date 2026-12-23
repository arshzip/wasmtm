/*
 * What the car's paint shows: the world where the car is now, not where the
 * race began. One side of a small cube is drawn each frame from the car's own
 * place; when all six are there the paint fades over to them while the next
 * six are drawn, so nothing jumps. No mipmaps: those of a drawn cube are not
 * made everywhere.
 */
import * as THREE from 'three';

/* the paint's uniforms: the last cube but one, the last, and how far from one to the other */
export const liveUniforms = () => ({
  v2LiveA: { value: null as THREE.CubeTexture | null },
  v2LiveB: { value: null as THREE.CubeTexture | null },
  v2LiveMix: { value: 0 },
  v2LiveOn: { value: 0 },
});
export type LiveUniforms = ReturnType<typeof liveUniforms>;

export class Around {
  private readonly cubes: THREE.WebGLCubeRenderTarget[];
  private readonly cameras: THREE.PerspectiveCamera[];
  private side = 0;
  private filled = 0;
  private next = 0;
  private frame = 0;
  private readonly at = new THREE.Vector3();

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly uniforms: LiveUniforms, size: number, private readonly every = 1) {
    this.cubes = [0, 1, 2].map(() => new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter }));
    /* as three's CubeCamera has them */
    const looks: [THREE.Vector3, THREE.Vector3][] = [
      [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)],
      [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0)],
      [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1)],
      [new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1)],
      [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)],
      [new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0)],
    ];
    this.cameras = looks.map(([to, up]) => {
      const camera = new THREE.PerspectiveCamera(-90, 1, 0.4, 50000);
      camera.up.copy(up);
      camera.lookAt(to);
      return camera;
    });
  }

  /** Before each frame is drawn: another side of the world round a car at `place`, without what is `hidden`. At first all six. */
  update(scene: THREE.Scene, place: THREE.Vector3, up: THREE.Vector3, hidden: THREE.Object3D[]): void {
    const sides = this.filled === 0 ? 6 : this.frame++ % this.every === 0 ? 1 : 0;
    if (sides === 0) return;
    const at = this.at.copy(place).addScaledVector(up, 0.9);
    const were = hidden.map((o) => o.visible);
    for (const o of hidden) o.visible = false;
    const target = this.renderer.getRenderTarget();
    const shadows = this.renderer.shadowMap.autoUpdate;
    this.renderer.shadowMap.autoUpdate = false;
    for (let i = 0; i < sides; i++) {
      const camera = this.cameras[this.side];
      camera.position.copy(at);
      camera.updateMatrixWorld();
      this.renderer.setRenderTarget(this.cubes[this.next], this.side);
      this.renderer.clear();
      this.renderer.render(scene, camera);
      if (++this.side < 6) continue;
      this.side = 0;
      this.filled++;
      this.uniforms.v2LiveA.value = this.filled > 1 ? this.uniforms.v2LiveB.value : (this.cubes[this.next].texture as THREE.CubeTexture);
      this.uniforms.v2LiveB.value = this.cubes[this.next].texture as THREE.CubeTexture;
      this.uniforms.v2LiveOn.value = 1;
      this.next = (this.next + 1) % 3;
    }
    this.uniforms.v2LiveMix.value = this.side / 6;
    this.renderer.setRenderTarget(target);
    this.renderer.shadowMap.autoUpdate = shadows;
    hidden.forEach((o, i) => (o.visible = were[i]));
  }

  dispose(): void {
    for (const cube of this.cubes) cube.dispose();
  }
}

const HEAD = /* glsl */ `
  uniform samplerCube v2LiveA, v2LiveB;
  uniform float v2LiveMix, v2LiveOn;
  vec3 v2LiveOne(vec3 way) { return min(mix(textureLod(v2LiveA, way, 0.0).rgb, textureLod(v2LiveB, way, 0.0).rgb, v2LiveMix), vec3(12.0)); }
  /* four looks close together: on a flat panel the cube's own pixels would show */
  vec3 v2Live(vec3 way) {
    vec3 a = normalize(cross(way, abs(way.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))) * 0.0055, b = cross(way, a);
    return 0.25 * (v2LiveOne(way + a + b * 0.4) + v2LiveOne(way - a - b * 0.4) + v2LiveOne(way + b - a * 0.4) + v2LiveOne(way - b + a * 0.4));
  }
`;

/** Makes a material (before it is put in its map's light) show the world around it: its lacquer always, itself as far as it is smooth. `dull`: a number in the shader, 1 where there is no lacquer. */
export function showsAround<M extends THREE.MeshStandardMaterial>(material: M, uniforms: LiveUniforms, lacquer = 0.06, dull = ''): M {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    const maps = THREE.ShaderChunk.lights_fragment_maps
      .replace('radiance += iblRadiance;', `{
        vec3 way = inverseTransformDirection( reflect( -geometryViewDir, geometryNormal ), viewMatrix );
        radiance += mix( iblRadiance, v2Live( way ), v2LiveOn * smoothstep( 0.34, 0.10, material.roughness ) );
      }`)
      .replace(/clearcoatRadiance \+= getIBLRadiance\( geometryViewDir, geometryClearcoatNormal, material\.clearcoatRoughness \);/, `{
        vec3 way = inverseTransformDirection( reflect( -geometryViewDir, geometryClearcoatNormal ), viewMatrix );
        clearcoatRadiance += v2LiveOn > 0.5 ? v2Live( way ) : getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
      }`);
    if (!maps.includes('v2Live( way )')) console.warn('the paint shows nothing around it: three has changed');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD}`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoatF0 = vec3(${lacquer.toFixed(3)});\n${dull ? `material.clearcoat *= 1.0 - ${dull};\n` : ''}#endif`)
      .replace('#include <lights_fragment_maps>', maps);
  };
  return material;
}
