import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// Procedural chrome star: a concave four-point outline, extruded with a deep bevel,
// lit by a neutral room environment plus violet rim lights.
export function createChromeStar(canvas, host) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, .1, 100);
  camera.position.set(0, 0, 9);
  const pmrem = new THREE.PMREMGenerator(renderer), env = pmrem.fromScene(new RoomEnvironment(), .04).texture;
  scene.environment = env;

  const shape = new THREE.Shape(), arm = 1.9, pinch = .5;
  shape.moveTo(arm, 0);
  for (let i = 0; i < 4; i++) {
    const b = i * Math.PI / 2 + Math.PI / 4, c = (i + 1) * Math.PI / 2;
    shape.quadraticCurveTo(Math.cos(b) * pinch, Math.sin(b) * pinch, Math.cos(c) * arm, Math.sin(c) * arm);
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: .04, bevelEnabled: true, bevelThickness: .22, bevelSize: .07, bevelSegments: 20, curveSegments: 64 });
  geo.center(); geo.computeVertexNormals();
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xd9d4f2, metalness: 1, roughness: .16, clearcoat: 1, clearcoatRoughness: .08, iridescence: .35 });
  const star = new THREE.Mesh(geo, mat); scene.add(star);
  const rim1 = new THREE.PointLight(0xa855f7, 40, 30); rim1.position.set(-4, 3, 3); scene.add(rim1);
  const rim2 = new THREE.PointLight(0xffffff, 18, 30); rim2.position.set(4, -2, 5); scene.add(rim2);

  let frame = 0, visible = false, t = 0, mx = 0, my = 0;
  const resize = () => { const w = host.clientWidth, h = host.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix(); };
  const move = e => { mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5; };
  const tick = () => {
    frame = 0; if (!visible) return;
    t += .008;
    const r = host.getBoundingClientRect(), s = 1 - (r.top + r.height / 2) / innerHeight;
    star.rotation.set(-.32 + my * .35 + Math.sin(t * .7) * .12, Math.sin(t * .5) * .55 + s * .5 + mx * .45, .3 + t * .22 + s * .8);
    renderer.render(scene, camera); frame = requestAnimationFrame(tick);
  };
  resize(); addEventListener('resize', resize); addEventListener('pointermove', move, { passive: true });
  return {
    setVisible(v) { visible = v; if (v && !frame) frame = requestAnimationFrame(tick); },
    dispose() { cancelAnimationFrame(frame); removeEventListener('resize', resize); removeEventListener('pointermove', move); geo.dispose(); mat.dispose(); env.dispose(); pmrem.dispose(); renderer.dispose(); },
  };
}
