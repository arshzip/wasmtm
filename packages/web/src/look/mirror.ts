/* What the lake and the river reflect: the scene again, from below the water. */
import * as THREE from 'three';

export class Mirror {
  readonly target: THREE.WebGLRenderTarget;
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly look = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly background = new THREE.Color();

  constructor(
    private readonly level: number,
    width: number,
  ) {
    this.target = new THREE.WebGLRenderTarget(width, Math.round(width * 0.5), { type: THREE.HalfFloatType, samples: 0 });
  }

  /** Draws `scene` (the parts of it that are visible) as the water sees it. */
  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, from: THREE.PerspectiveCamera, matrix: THREE.Matrix4): void {
    const c = this.camera;
    from.getWorldPosition(this.eye);
    from.getWorldDirection(this.look);
    c.fov = from.fov;
    c.aspect = from.aspect;
    c.near = from.near;
    c.far = from.far;
    c.up.set(0, 1, 0).applyQuaternion(from.getWorldQuaternion(new THREE.Quaternion()));
    c.up.y *= -1;
    c.position.set(this.eye.x, 2 * this.level - this.eye.y, this.eye.z);
    c.lookAt(c.position.x + this.look.x, c.position.y - this.look.y, c.position.z + this.look.z);
    c.updateMatrixWorld();
    c.updateProjectionMatrix();
    matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    const before = renderer.getRenderTarget();
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.background);
    const { background, fog } = scene;
    const shadows = renderer.shadowMap.autoUpdate;
    scene.background = null;
    scene.fog = null;
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, c);
    renderer.setRenderTarget(before);
    renderer.setClearColor(this.background, alpha);
    renderer.shadowMap.autoUpdate = shadows;
    scene.background = background;
    scene.fog = fog;
  }

  dispose(): void {
    this.target.dispose();
  }
}
