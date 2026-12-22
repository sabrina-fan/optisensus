import * as THREE from 'three';
import {animate, stagger} from 'animejs';

const sketch = new window.p5((p) => {
  p.setup = () => p.createCanvas(320, 200);
  p.draw = () => {
    p.background('#261b27');
    p.noStroke();
    for (let i = 0; i < 72; i++) {
      const angle = (i * p.TWO_PI) / 72;
      const radius = 56 + 22 * p.sin(5 * angle + p.frameCount * 0.04);
      p.fill(i % 3 === 0 ? '#f7aa80' : '#d684c8');
      p.circle(160 + radius * p.cos(angle), 100 + radius * p.sin(angle), 4);
    }
  };
}, document.querySelector('#p5'));

animate('svg circle', {
  cx: [35, 285],
  duration: 1100,
  delay: stagger(120),
  alternate: true,
  loop: true,
  ease: 'inOutSine',
});

const renderer = new THREE.WebGLRenderer({antialias: true, preserveDrawingBuffer: true});
renderer.setSize(320, 200);
document.querySelector('#three').append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#202823');
const camera = new THREE.PerspectiveCamera(42, 320 / 200, 0.1, 100);
camera.position.z = 4.8;
const mesh = new THREE.Mesh(new THREE.TorusKnotGeometry(0.72, 0.23, 96, 16), new THREE.MeshNormalMaterial());
scene.add(mesh);
renderer.setAnimationLoop((time) => {
  mesh.rotation.set(time * 0.0006, time * 0.001, 0.2);
  renderer.render(scene, camera);
});
window.addEventListener('pagehide', () => {
  sketch.remove();
  renderer.setAnimationLoop(null);
  mesh.geometry.dispose();
  mesh.material.dispose();
  renderer.dispose();
});
