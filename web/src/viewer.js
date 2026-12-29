import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { MAT, boxUV, materialFor } from './materials.js';
import { buildScene, sceneSteps, mergeStatic } from './scene.js';
import { sliced, afterFrame } from './state.js';
import { piecesKnown } from './mesh.js';
import { takeGL } from './gl-ahead.js';
import { ViewTools } from './blueprint.js';
import { t } from './i18n.js';

const MAC = /Mac|iPhone|iPad/.test(navigator.userAgentData?.platform ?? navigator.platform ?? '');

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);      // OpenSCAD is Z-up
const FOV = 30;                                 // the view's angle of view (top to bottom), degrees
const VIEW_DIR = new THREE.Vector3(-0.55, -1, 0.6).normalize();   // front-left, from above
const MAX_POLAR = Math.PI / 2 - 0.03;           // the camera's lowest: just above the floor
// motion: off for those who ask the system for less of it
const CALM = matchMedia('(prefers-reduced-motion: reduce)');
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeBack = (t) => 1 + 2.6 * (t - 1) ** 3 + 1.6 * (t - 1) ** 2;      // past the end and back: it settles
// the outline of the part a step edits: a little off the surfaces (no z-fighting), a thin line, a faint fill
const MARK_PAD = 1.2, MARK_FILL = 0.05, MARK_LINE = 1.6;
const signal = () => getComputedStyle(document.documentElement).getPropertyValue('--signal').trim() || '#d81f12';

// (a phone's 3D view: the pixels it draws at most)
const PHONE_PIXELS = 1.3e6;

export class Viewer {
  constructor(el) {
    this.el = el;
    const mobile = matchMedia('(max-width: 900px)').matches;
    // (see through: the studio behind the build is the page's, .viewer in style.css - the film's table can lie under
    // it too, film.js)
    // (its WebGL context made ahead, if the film made one: gl-ahead.js)
    const made = takeGL();
    this.renderer = new THREE.WebGLRenderer(made ? { canvas: made.canvas, context: made.gl, antialias: true, alpha: true } : { antialias: true, alpha: true });
    this.renderer.setClearColor(0x000000, 0);
    // A phone draws straight to the screen, with the context's own smoothed edges (nearly free on its GPU), as sharp as
    // the screen within PHONE_PIXELS: through the composer it took one more pass and a 16-bit picture, with neither. If
    // it cannot keep up, it draws fewer pixels (pace).
    this.direct = mobile;
    this.ease = 1;                                        // (how much of its sharpness it keeps: pace)
    this.renderer.setPixelRatio(mobile ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;   // (PCFSoftShadowMap is gone from three.js)
    // the shadows are drawn again only when something in the scene moved - not for the camera alone (loop)
    this.renderer.shadowMap.autoUpdate = false;
    el.appendChild(this.renderer.domElement);
    // the keyboard turns it too: arrows orbit, + / - zoom, Home (or 0) frames it again; its label says what it shows
    const canvas = this.renderer.domElement;
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.addEventListener('keydown', (e) => this.onKey(e));
    // The wheel scrolls the page, not the camera: the view fills most of a desktop screen, and a wheel that zoomed it
    // kept the page from ever going on (to the builds, the credits). Ctrl / ⌘ + wheel zooms - a trackpad's pinch comes
    // as a ctrl wheel too - and the wheel alone where the page cannot scroll anyway: the view on the whole screen, a
    // phone's one-screen configurator. (Listened to before OrbitControls - made below - so it decides each time.)
    canvas.addEventListener('wheel', (e) => {
      const html = document.documentElement.classList;
      const zoom = e.ctrlKey || e.metaKey || html.contains('view-full') || html.contains('locked');
      const c = this.controls;
      if (!c) return;
      c.enableZoom = zoom;
      // (OrbitControls takes a ctrl wheel for a pinch and makes it 10× stronger: a mouse's ctrl notch, ~100, brought
      // back to a pinch's size)
      c.zoomSpeed = e.ctrlKey && (e.deltaMode !== 0 || Math.abs(e.deltaY) >= 40) ? 0.1 : 1;
      if (!zoom && c.enabled && !this.pinned) this.wheelHint(el);
    }, { passive: true });
    // (Ctrl / ⌘ + wheel over the view's own keys and labels - the bar under the build, the legend, the corner - zooms
    // the build too: the page under the pointer moves on a plain wheel, and the keys are where it often stops; else the
    // browser zoomed the page, or scrolled it)
    el.closest('.viewer')?.addEventListener('wheel', (e) => {
      if (e.target === canvas || !(e.ctrlKey || e.metaKey) || !this.controls?.enabled || this.pinned) return;
      e.preventDefault();
      canvas.dispatchEvent(new WheelEvent('wheel', e));
    }, { passive: false });

    this.scene = new THREE.Scene();
    this.lit = false;                                     // (the studio's light: light(), apart - it takes a while)
    this.compiling = null;                                // (a model's shaders, compiling alongside: load)
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 1, 50000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.reach = [0, Infinity];                           // (how near and how far the camera goes: fit)
    this.limits(true);
    this.controls.addEventListener('change', () => { this.turned = true; this.kick?.(); });
    // a drag takes the camera from a glide; while a finger or the mouse holds it, frames are asked for
    this.controls.addEventListener('start', () => { this.stopFly?.(); this.dragging = true; this.kick?.(); });
    this.controls.addEventListener('end', () => { this.dragging = false; this.kick?.(); });

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8b8f99, 0.6));
    this.key = new THREE.DirectionalLight(0xffffff, 2.2);
    this.key.castShadow = true;
    this.key.shadow.mapSize.setScalar(mobile ? 1024 : 2048);   // (phones: a quarter of the shadow work)
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.6;
    this.scene.add(this.key, this.key.target);
    const rim = new THREE.DirectionalLight(0xdfe8ff, 0.6);
    rim.position.set(1.6, 1.4, 0.8);
    this.scene.add(rim);

    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.22 }));
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);

    this.composer = new EffectComposer(this.renderer,
      new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new OutputPass());

    this.model = null;
    this.extras = null;
    this.printMats = [];
    this.filament = [0x26282c, 0x2e3035, 0x36383d];
    this.show = { cables: true, side: true };
    this.parts = null;        // the boxes of the assembly's parts (SCENE parts), what a step can point at
    this.marks = new Set();   // outlines on screen (the one pointed at, and pulses)
    this.mark = null;         // the outline of what the steps point at, and that target
    this.pointKey = '';
    this.pointTarget = null;
    this.setTheme('light');
    new ResizeObserver(() => this.resize()).observe(el);
    this.resize();
    this.camera.position.set(-300, -500, 300);
    this.hooks = [];          // per-frame callbacks (animations)
    this.active = true;       // paused while scrolled out of view
    this.shadowsDue = false;  // (the shadows to draw again: see the loop)
    this.shadowSkip = 0;
    // the frames: one is asked for only while there is something to draw (dirty, an animation, the camera moving or
    // held); at rest nothing runs at all, not even an empty requestAnimationFrame
    let last = performance.now();
    let frame = 0;
    const loop = (now) => {
      frame = 0;
      const dt = Math.min(0.1, Math.max(0, now - last) / 1000);
      last = now;
      if (!this.active && !this.pinned) return;           // (the IntersectionObserver asks again when it is back;
                                                          //  the film holds it on screen elsewhere: pinned)
      if (this.compiling) return;                         // (the new model's shaders: the frame before stays)
      // the damping after a drag works per refresh: kept to the same time at 60, 120 or 144 Hz
      this.controls.dampingFactor = 1 - Math.pow(1 - 0.12, Math.max(dt, 1 / 240) * 60);
      for (const f of [...this.hooks]) f(dt);
      // controls.update() is true while the camera moves (dragging, and the damping after it)
      const moved = this.controls.update() || this.turned;
      this.turned = false;
      const changed = this._dirty || this.hooks.length > 0;
      if (moved || changed || this.shadowsDue) {
        // (the camera alone turned: the shadows are as they were. Something moved: they are drawn again - the whole
        // scene once more, from the light. While the film builds the PC on its stage (pinned) its pieces move in every
        // frame: their shadows follow every other frame, and once more as they stop)
        if (changed) this.shadowsDue = true;
        if (this.shadowsDue && (!this.pinned || !changed || ++this.shadowSkip >= 2)) {
          this.renderer.shadowMap.needsUpdate = true;
          this.shadowsDue = false;
          this.shadowSkip = 0;
        }
        this._dirty = false;
        this.depthRange();
        this.draw();
        this.pace(dt);
        this.tools?.place();                              // the blueprint's labels follow (only when it drew)
      }
      if (moved || this._dirty || this.hooks.length || this.dragging || this.shadowsDue) this.kick();
    };
    this.kick = () => {
      if (frame) return;
      last = Math.max(last, performance.now() - 1000 / 60);   // (after a rest the first step is one frame, not a jump)
      frame = requestAnimationFrame(loop);
    };
    // (its first frame's shaders - the floor, the composer's passes - compiled alongside the page before it is drawn)
    const base = this.compiling = this.prime(() => this.draw()).then(() => {
      if (this.compiling === base) this.compiling = null;
      this.dirty = true;
    });
    this.kick();
    new IntersectionObserver(([e]) => { this.active = e.isIntersecting; this.dirty = true; }).observe(el);
    // the blueprint and the explode, in the page's viewer only (not in an off-screen one, the GLB export)
    const bar = el.closest('.viewer')?.querySelector('.floatbar');
    this.tools = bar ? new ViewTools(this, bar) : null;
  }

  // The studio's light (a room, blurred into an environment map): the slowest step of the view's start, apart, so its
  // start can be spread over a pause or two (engine.js). A model is never drawn without it.
  light() {
    this.lit ||= (async () => {
      const r = this.renderer;
      const pmrem = new THREE.PMREMGenerator(r);
      const room = new RoomEnvironment();
      // (its shaders - the room's, the blur's - compiled alongside the page first: compiled as it draws, they held
      // the page half a second. PMREMGenerator's own steps, three.js 0.186: anything amiss, it draws as it always did)
      try {
        pmrem._setSize(256);
        pmrem._allocateTargets().dispose();
        // (a quarter of the samples of its glossy blur: the same soft room, and its shader a quarter of the work to
        // build - on Windows' Direct3D the 256 of them took half a second, at the first draw)
        const ggx = pmrem._ggxMaterial;
        if (ggx?.defines?.GGX_SAMPLES > 64) { ggx.defines.GGX_SAMPLES = 64; ggx.needsUpdate = true; }
        await this.prime(() => pmrem.fromScene(room, 0.04).dispose());
      } catch (e) { /* drawn as it comes */ }
      this.scene.environment = pmrem.fromScene(room, 0.04).texture;
      this.scene.environmentIntensity = 0.75;
      pmrem.dispose();
      this.dirty = true;
    })();
    return this.lit;
  }

  // The first draw of everything in the scene, ahead and off screen - what is hidden for now too (the cables, while
  // the film builds the PC): its shaders compiled alongside the page (KHR_parallel_shader_compile), then drawn a few
  // pieces at a time, each in a pause of the scroll, which takes their buffers to the GPU. So no frame seen later is a
  // first one, and no step of it holds the page for long.
  async warm() {
    await this.light();
    await this.compiling;
    const was = new Map(), culled = [], meshes = [];
    this.scene.traverse((o) => {
      was.set(o, o.visible);
      o.visible = true;
      if (o.isMesh && o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
      if (o.isMesh) meshes.push(o);
    });
    const job = this.compiling = this.compile();
    try {
      await job;
      for (const m of meshes) m.visible = false;
      for (let i = 0; i < meshes.length;) {
        let tris = 0;
        const batch = [];
        while (i < meshes.length && batch.length < 40 && tris < 40000) {
          const m = meshes[i++];
          batch.push(m);
          const g = m.geometry;
          tris += (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3;
        }
        for (const m of batch) m.visible = true;
        this.renderer.shadowMap.needsUpdate = true;
        this.draw();
        for (const m of batch) m.visible = false;
        if (i < meshes.length) await afterFrame();          // (a frame between)
      }
    } finally {
      for (const [o, v] of was) o.visible = v;
      for (const o of culled) o.frustumCulled = true;
      if (this.compiling === job) this.compiling = null;
      this.dirty = true;
    }
  }

  // The scene around a build made ahead, a piece at a time, each in a pause of the scroll: the load that comes with
  // the same scene takes it as it is (show3d)
  async prepareScene(data) {
    const key = JSON.stringify(data);
    const { group, steps } = sceneSteps(data);
    await sliced(steps);                                    // (a few ms of it after each frame)
    // (its meshes' spheres too, which show3d reads: one at a time)
    const meshes = [];
    group.traverse((m) => { if (m.isMesh && !m.geometry.boundingSphere) meshes.push(m); });
    await sliced(meshes.map((m) => () => m.geometry.computeBoundingSphere()));
    // (then drawn in fewer pieces: what looks the same in each part of it, one mesh - scene.js)
    await sliced([() => mergeStatic(group)]);
    this.prepared = { key, group };
  }

  // the scene's shaders, compiled alongside the page - as they are drawn (draw): into the composer's target (no tone
  // mapping there, the output pass does it) or, on a phone, to the screen - in the other they would be other shaders. A few at a time, after each frame: a shader's source built
  // and handed over is a few ms, a whole build's at once was a long task. (One of each kind: the same materials on the
  // same kind of thing make the same shader.)
  async compile() {
    const r = this.renderer, kinds = new Set(), objs = [];
    this.scene.traverse((o) => {
      if (!(o.isMesh || o.isLine || o.isPoints || o.isSprite) || !o.material) return;
      const a = o.geometry?.attributes ?? {};
      const k = [...[o.material].flat().map((m) => m.uuid), o.type, o.receiveShadow, o.castShadow, !!a.color, !!a.tangent, !!a.uv, !!o.geometry?.morphAttributes?.position].join();
      if (!kinds.has(k)) { kinds.add(k); objs.push(o); }
    });
    const jobs = [];
    await sliced(objs.map((o) => () => {
      const was = r.getRenderTarget();
      r.setRenderTarget(this.direct ? null : this.composer.readBuffer);
      try { jobs.push(r.compileAsync(o, this.camera, this.scene).catch(() => {})); } catch (e) { /* drawn as it comes */ }
      r.setRenderTarget(was);
    }), 5);
    await Promise.all(jobs);
  }

  // A dry run of `draw`: each of its draws a compile instead, alongside the page - in the very state it draws in (its
  // targets, its tone mapping: in any other, the shaders it then draws with are others, built on the spot and waited
  // for, a long task). Then `draw` itself finds them all made.
  async prime(draw) {
    const r = this.renderer, jobs = [], render = r.render;
    r.render = (scene, camera) => { jobs.push(r.compileAsync(scene, camera).catch(() => {})); };
    try { draw(); } catch (e) { /* drawn as it comes */ } finally { r.render = render; }
    await Promise.all(jobs);
  }

  // one frame, as this screen gets it
  draw() {
    if (this.direct) this.renderer.render(this.scene, this.camera);
    else this.composer.render();
  }

  // how sharp a phone draws: its screen's own pixels, as many as PHONE_PIXELS allow, less what pace() took
  sharpness(w, h) {
    return Math.max(1, Math.min(window.devicePixelRatio, Math.sqrt(PHONE_PIXELS / (w * h))) * this.ease);
  }

  // A phone that draws one frame after another too slowly (a glide, a finger turning the build) draws fewer pixels from
  // there on: smooth comes before sharp. (Frames in a row only: the first after a rest says nothing.)
  pace(dt) {
    if (!this.direct || this.ease <= 0.5) return;
    const now = performance.now();
    if (now - (this.pacedAt ?? 0) > 150) this.slow = this.paced = 0;
    this.pacedAt = now;
    if (++this.paced < 3) return;
    this.slow = dt > 0.04 ? this.slow + 1 : Math.max(0, this.slow - 0.5);
    if (this.slow < 6) return;
    this.slow = this.paced = 0;
    this.ease *= 0.75;
    this.size = null;
    this.resize();
    this.draw();                                          // (its buffer made anew is empty: not a blank frame)
  }

  // something changed on screen: a frame is asked for
  get dirty() { return this._dirty; }
  set dirty(on) { this._dirty = on; if (on) this.kick?.(); }

  // what the view shows, for screen readers (the canvas is an image to them)
  setLabel(text) {
    this.renderer.domElement.setAttribute('aria-label', text);
  }

  onKey(e) {
    this.stopFly?.();
    const step = Math.PI / 18;
    const up = THREE.Object3D.DEFAULT_UP;                  // Z
    const off = this.camera.position.clone().sub(this.controls.target);
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') off.applyAxisAngle(up, e.key === 'ArrowLeft' ? -step : step);
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const right = new THREE.Vector3().crossVectors(off, up).normalize();
      const tilted = off.clone().applyAxisAngle(right, e.key === 'ArrowUp' ? step : -step);
      const a = tilted.angleTo(up);
      if (a > 0.05 && a < Math.PI - 0.05) off.copy(tilted);
    }
    else if (e.key === '+' || e.key === '=') off.multiplyScalar(0.85);
    else if (e.key === '-' || e.key === '_') off.multiplyScalar(1 / 0.85);
    else if (e.key === 'Home' || e.key === '0') { e.preventDefault(); this.fit(); return; }
    else return;
    e.preventDefault();
    this.camera.position.copy(this.controls.target).add(off);
    this.controls.update();
  }

  setTheme(theme) {
    this.dirty = true;
    this.scene.background = null;                         // (the studio is the page's: .viewer)
    // the outlines take the accent of the theme (the page has switched it already)
    const c = signal();
    for (const m of this.marks) for (const mat of m.userData.mats) mat.color.set(c);
    this.tools?.theme(theme);
  }

  resize() {
    this.dirty = true;
    const w = Math.max(this.el.clientWidth, 1);
    const h = Math.max(this.el.clientHeight, 1);
    // (the same size: its buffers stay - made anew, they were a long frame where the film hands over, assemble.js)
    if (w !== this.size?.[0] || h !== this.size?.[1]) {
      this.size = [w, h];
      if (this.direct) this.renderer.setPixelRatio(this.sharpness(w, h));
      this.renderer.setSize(w, h, false);
      if (!this.direct) this.composer.setSize(w, h);
    }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  clear() {
    this.dirty = true;
    this.stopArrive?.();
    this.tools?.cleared();
    for (const o of [this.model, this.extras]) {
      if (!o) continue;
      this.scene.remove(o);
      o.traverse((c) => { c.geometry?.dispose(); [].concat(c.material ?? []).forEach((m) => m.dispose()); });
    }
    this.model = this.extras = null;
    this.printMats = [];
    // the outlines belong to this model: they go with it (the one pointed at comes back with the next one)
    for (const m of [...this.marks]) this.dropMark(m);
    this.mark = null;
    this.parts = null;
  }

  // filament colours for [adapter, fillers, modules]
  setFilament(hexes) {
    this.dirty = true;
    this.filament = hexes;
    for (const { mat, i } of this.printMats) mat.color.setHex(hexes[i]);
  }

  // cables / side panel on or off, without re-rendering
  setVisible(what, on) {
    this.dirty = true;
    this.show[what] = on;
    // (the cables stay away while the build is apart)
    const off = what === 'cables' && this.tools?.cablesHidden;
    this.extras?.traverse((o) => { if (o.userData.role === what) o.visible = on && !off; });
  }

  // one STL (a printed part) or a coloured 3MF -> group of meshes with real materials. `pre`: the 3MF read already,
  // off the page's thread (mesh.js) - only the materials are left to do here
  parse(buffer, ext, pre = null) {
    const obj = new THREE.Group();
    const add = (geo, mat) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = m.receiveShadow = true;
      obj.add(m);
      return m;
    };
    if (ext === '3mf' && pre) {
      for (const p of pre) {
        const { mat, print, slot } = materialFor(p.hex, this.filament);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(p.position, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(p.normal, 3));
        const tile = print ? 24 : mat.map ? 40 : 0;          // (boxUV's tiles, materials.js)
        if (tile) {
          const uv = p.uv.slice();
          for (let i = 0; i < uv.length; i++) uv[i] /= tile;
          geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        }
        if (print) this.printMats.push({ mat, i: slot });
        if (p.pieces) piecesKnown.set(geo, p.pieces);       // (its connected pieces, found there too: explode.js)
        if (p.bounds) {                                     // (and its box and sphere)
          const [x0, y0, z0, x1, y1, z1, r] = p.bounds;
          geo.boundingBox = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
          geo.boundingSphere = new THREE.Sphere(geo.boundingBox.getCenter(new THREE.Vector3()), r);
        }
        add(geo, mat);
      }
    } else if (ext === '3mf') {
      new ThreeMFLoader().parse(buffer).traverse((c) => {
        if (!c.isMesh) return;
        c.updateWorldMatrix(true, false);
        const src = [].concat(c.material)[0];
        const hex = src?.color ? src.color.getHex(THREE.SRGBColorSpace) : 0x808080;
        const { mat, print, slot } = materialFor(hex, this.filament);
        let geo = c.geometry.clone().applyMatrix4(c.matrixWorld);
        if (print) {
          geo = boxUV(geo);
          this.printMats.push({ mat, i: slot });
        } else if (mat.map) geo = boxUV(geo, 40);           // textured parts (PCBs) need UVs too
        geo.computeVertexNormals();
        add(geo, mat);
      });
    } else {
      const geo = boxUV(new STLLoader().parse(buffer));
      geo.computeVertexNormals();
      const mat = MAT.filament(this.filament[0]);
      this.printMats.push({ mat, i: 0 });
      add(geo, mat);
    }
    return obj;
  }

  // buffer: STL (one printed part) or 3MF (coloured assembly). scene: parsed SCENE data
  load(buffer, ext, opts = {}) {
    this.clear();
    const obj = this.parse(buffer, ext, opts.meshes);
    this.show3d(obj, opts);
    // a build comes in apart and puts itself together (blueprint.js); anything else settles into place
    if (!this.tools?.loaded(opts.keepView, opts.still)) this.arrive(obj, opts.keepView);
  }

  // an animation of the view: f(0..1) on every frame for `ms`, then it is gone (the view only draws while
  // something moves). Returns how to stop it.
  run(ms, f, done) {
    if (CALM.matches) { f(1); done?.(); this.dirty = true; return () => {}; }
    let t = 0;
    const stop = () => { const i = this.hooks.indexOf(hook); if (i >= 0) this.hooks.splice(i, 1); this.dirty = true; };
    const hook = (dt) => { t = Math.min(1, t + dt * 1000 / ms); f(t); if (t >= 1) { stop(); done?.(); } };
    this.hooks.push(hook);
    this.dirty = true;                                    // (the frames start)
    return stop;
  }

  // a new result settles into place (a little for an edit, more for another piece): the eye catches the change
  arrive(obj, edit) {
    const from = edit ? 0.985 : 0.93;
    const c = (this.focus ?? this.whole).getCenter(new THREE.Vector3());
    this.stopArrive = this.run(edit ? 240 : 420, (t) => {
      const s = from + (1 - from) * easeBack(t);
      obj.scale.setScalar(s);
      obj.position.copy(c).multiplyScalar(1 - s);          // (about the middle of what is on screen)
    }, () => { this.stopArrive = null; });
  }

  // several named pieces (the animated hero): items = [{ name, buffer, ext }]
  loadGroups(items, opts = {}) {
    this.clear();
    const root = new THREE.Group();
    this.groups = {};
    for (const it of items) {
      const g = this.parse(it.buffer, it.ext ?? '3mf');
      g.name = it.name;
      this.groups[it.name] = g;
      root.add(g);
    }
    this.show3d(root, opts);
  }

  show3d(obj, { keepView = false, focus = null, scene = null } = {}) {
    this.light();
    this.dirty = true;
    this.model = obj;
    this.scene.add(obj);
    if (scene) {
      const made = this.prepared?.key === JSON.stringify(scene) ? this.prepared.group : null;
      this.prepared = null;
      this.extras = made ?? buildScene(scene);
      this.scene.add(this.extras);
      for (const k of Object.keys(this.show)) this.setVisible(k, this.show[k]);
    }
    // the little things (screws, LEDs, port shells) cast no shadow: one you could not see is a draw saved, every frame
    for (const root of [obj, this.extras]) root?.traverse((m) => {
      if (!m.isMesh || !m.castShadow) return;
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      if (m.geometry.boundingSphere.radius < 7) { m.castShadow = false; m.userData.noShadow = true; }
    });
    // its shaders compile alongside the page; the view waits for them (a frame or two - longer only the first time)
    const job = this.compile().then(() => {
      if (this.compiling === job) { this.compiling = null; this.dirty = true; }
    });
    this.compiling = job;

    const box = new THREE.Box3().setFromObject(obj);
    if (this.extras) box.union(new THREE.Box3().setFromObject(this.extras));
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const span = Math.max(size.x, size.y, size.z, 50);
    this.floor.scale.set(span * 6, span * 6, 1);
    this.floor.position.set(center.x, center.y, box.min.z - 0.5);
    this.key.position.copy(center).add(new THREE.Vector3(-0.6, -1.0, 1.6).multiplyScalar(span * 1.5));
    this.key.target.position.copy(center);
    const sc = this.key.shadow.camera;
    sc.left = sc.bottom = -span;
    sc.right = sc.top = span;
    sc.near = span * 0.2;
    sc.far = span * 5;
    sc.updateProjectionMatrix();

    this.focus = focus ? box.clone().intersect(new THREE.Box3(new THREE.Vector3(...focus.min), new THREE.Vector3(...focus.max))) : null;
    if (this.focus?.isEmpty()) this.focus = null;
    this.whole = box;
    // (a waiting entry from a side is the first model's way in, whatever the view)
    if (!keepView || this.entry) this.fit(undefined, this.entry);
    this.entry = null;
    // a step still pointed at: its outline is there at once on the new result (it was on screen already)
    this.parts = scene?.parts ?? null;
    const boxes = this.partBoxes(this.pointTarget);
    if (boxes.length) {
      this.mark = this.makeMark(boxes);
      this.setMark(this.mark, 1);
    }
  }

  // A wheel over the view goes to the page: a word over it, for a moment, says how it zooms (Ctrl / ⌘ + wheel)
  wheelHint(el) {
    let n = this.hintEl;
    if (!n) {
      n = this.hintEl = document.createElement('div');
      n.className = 'wheel-hint';
      n.setAttribute('aria-hidden', 'true');
    }
    if (n.parentElement !== el) el.append(n);
    n.textContent = t('wheel_zoom', { k: MAC ? '⌘' : 'Ctrl' });
    n.classList.add('on');
    clearTimeout(this.hintT);
    this.hintT = setTimeout(() => n.classList.remove('on'), 1400);
  }

  // The camera's reach: never under the floor (a finger up the view of a phone took it there in one swipe), never so
  // far that the build is a dot or gone (a wheel that went on after the page stopped), never inside a part. Off while
  // the film has the camera (assemble.js: its own way goes from right above the table, and further back).
  limits(on = true) {
    const c = this.controls;
    this.unbound = !on;
    c.minPolarAngle = on ? 0.02 : 0;
    c.maxPolarAngle = on ? MAX_POLAR : Math.PI;
    c.minDistance = on ? this.reach[0] : 0;
    c.maxDistance = on ? this.reach[1] : Infinity;
  }

  fit(box = this.focus ?? this.whole, entry = null) {
    this.dirty = true;
    const pose = this.fitPose(box);
    if (!pose) return;
    // (as far as twice the view of the whole scene, as near as a hand's width)
    const all = this.fitPose(this.whole) ?? pose;
    this.reach = [8, Math.max(all.eye.distanceTo(all.target), pose.eye.distanceTo(pose.target)) * 2];
    if (!this.unbound) this.limits(true);
    this.camera.near = pose.near;
    this.camera.far = pose.far;
    this.camera.updateProjectionMatrix();
    this.flyTo(pose.eye, pose.target, entry);
  }

  // where fit() puts the camera (at the view's own angle of view, FOV, and shape)
  fitPose(box = this.focus ?? this.whole, aspect = this.camera.aspect) {
    if (!box) return null;
    const center = box.getCenter(new THREE.Vector3());
    const radius = box.getBoundingSphere(new THREE.Sphere()).radius;
    // the narrower of the two angles of view: a view taller than wide (a portrait window, a zoomed-out page) frames
    // by its width, else the sides of the model are cut
    const vHalf = THREE.MathUtils.degToRad(FOV / 2);
    const half = Math.min(vHalf, Math.atan(Math.tan(vHalf) * (aspect || 1)));
    const dist = radius / Math.sin(half) * (box === this.focus ? 0.85 : 0.8);
    return { eye: center.clone().addScaledVector(VIEW_DIR, dist), target: center, near: dist / 100, far: dist * 30 };
  }

  // the first model comes in from a side: the camera starts out along `dir` (a direction from the target) and glides
  // to the fitted view in `ms` (the film hands over to the configurator with it). Before the model is there it waits.
  enterFrom(dir, ms = 1100) {
    const entry = { dir: (dir?.isVector3 ? dir.clone() : new THREE.Vector3(...dir)).normalize(), ms };
    if (this.whole) this.fit(undefined, entry);
    else this.entry = entry;
  }

  // the camera glides to a view instead of jumping; the first time it comes in from further out, turning.
  // A drag or a key takes over at once.
  flyTo(eye, target, entry = null) {
    this.stopFly?.();
    const first = !this.flown;
    this.flown = true;
    const from = entry ? target.clone().addScaledVector(entry.dir, eye.distanceTo(target) * 1.3)
      : first ? target.clone().add(eye.clone().sub(target).multiplyScalar(1.3).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -0.45))
        : this.camera.position.clone();
    const fromT = first || entry ? target.clone() : this.controls.target.clone();
    this.stopFly = this.run(entry ? entry.ms : first ? 1100 : 480, (t) => {
      const k = easeOut(t);
      this.camera.position.lerpVectors(from, eye, k);
      this.controls.target.lerpVectors(fromT, target, k);
      this.controls.update();
    }, () => { this.stopFly = null; });
  }

  // the near plane as far out as the scene allows (it was a hundredth of the distance: the depth buffer then had too
  // little precision, and a cable inside the case came through its closed front as a dotted line). Only the frames
  // that draw: a box distance, the projection again only when it changes by more than a few per cent.
  depthRange() {
    const box = this.whole;
    if (!box) return;
    const cam = this.camera.position;
    const d = cam.distanceTo(this.controls.target);
    // (room round the scene for what moves out of it: the exploded parts, the outlines)
    const room = box.getSize(this._v ??= new THREE.Vector3()).length() * 0.1 + 180;
    const gap = Math.max(0, box.distanceToPoint(cam) - room);
    const near = Math.max(d / 100, Math.min(gap * 0.8, d / 2));
    if (Math.abs(near - this.camera.near) > this.camera.near * 0.04) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
  }

  // camera from eye + target (README captures)
  look(eye, target) {
    this.dirty = true;
    this.camera.position.set(...eye);
    this.controls.target.set(...target);
    const d = this.camera.position.distanceTo(this.controls.target);
    this.camera.near = d / 100;
    this.camera.far = d * 30;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  // ---------------------------------------------------------------- what a step edits
  // target: a list of 'front', 'posts', 'units', 'unit:k', 'zones', 'zone:i' -> boxes [[x0, y0, z0], [x1, y1, z1]]
  // from the SCENE parts of the assembly (none for a single piece)
  partBoxes(target) {
    const p = this.parts;
    if (!p || !target?.length) return [];
    const out = [];
    for (const t of target) {
      const [what, i] = t.split(':');
      if (what === 'front' && p.front) out.push(p.front);
      else if (what === 'posts') out.push(...(p.posts ?? []));
      else if (what === 'units' && p.units?.length) {
        // all of them: one box round the stack (they touch)
        const bs = p.units.map(([, b]) => b);
        out.push([[0, 1, 2].map((a) => Math.min(...bs.map((b) => b[0][a]))), [0, 1, 2].map((a) => Math.max(...bs.map((b) => b[1][a])))]);
      } else if (what === 'unit' && p.units?.[i]) out.push(p.units[i][1]);
      else if (what === 'zones') out.push(...(p.zones ?? []));
      else if (what === 'zone' && p.zones?.[i]) out.push(p.zones[i]);
      else if (what === 'floppy' && p.floppy?.length) out.push(p.floppy);         // the floppy bay's cover
    }
    return out;
  }

  // a thin outline and a faint fill round each box, in the accent colour, starting invisible
  makeMark(boxes) {
    const c = signal();
    const fill = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthWrite: false });
    const line = new LineMaterial({ color: c, linewidth: MARK_LINE, transparent: true, opacity: 0, depthWrite: false });
    const g = new THREE.Group();
    for (const [a, b] of boxes) {
      const min = new THREE.Vector3(...a).subScalar(MARK_PAD);
      const max = new THREE.Vector3(...b).addScalar(MARK_PAD);
      const size = max.clone().sub(min);
      const geo = new THREE.BoxGeometry(size.x, size.y, size.z);
      const edges = new THREE.EdgesGeometry(geo);
      const segs = new LineSegmentsGeometry().fromEdgesGeometry(edges);
      edges.dispose();
      for (const o of [new THREE.Mesh(geo, fill), new LineSegments2(segs, line)]) {
        o.position.copy(min).add(max).multiplyScalar(0.5);
        o.renderOrder = 2;                                 // over the model's transparent bits (window, glass)
        g.add(o);
      }
    }
    g.userData.mats = [fill, line];
    g.userData.k = 0;
    this.marks.add(g);
    this.scene.add(g);
    return g;
  }

  // k = 0..1: how much it shows; it grows a hair as it fades in (transform + opacity, nothing else changes)
  setMark(mark, k) {
    const [fill, line] = mark.userData.mats;
    mark.userData.k = k;
    fill.opacity = MARK_FILL * Math.min(k, 1.6);
    line.opacity = Math.min(1, k);
    const s = 1 + 0.012 * (1 - Math.min(k, 1));
    for (const o of mark.children) o.scale.setScalar(s);
    mark.visible = k > 0.001;
    this.dirty = true;
  }

  fadeMark(mark, to, ms, done) {
    mark.userData.stop?.();
    // (out of view the frame hooks wait: no fade to leave pending, it just is so)
    if (!this.active) { this.setMark(mark, to); done?.(); return; }
    const from = mark.userData.k;
    mark.userData.stop = this.run(ms, (t) => this.setMark(mark, from + (to - from) * easeOut(t)),
      () => { mark.userData.stop = null; done?.(); });
  }

  dropMark(mark) {
    mark.userData.stop?.();
    clearTimeout(mark.userData.timer);
    this.marks.delete(mark);
    this.scene.remove(mark);
    for (const o of mark.children) o.geometry.dispose();
    for (const m of mark.userData.mats) m.dispose();
    this.dirty = true;
  }

  // what the steps point at now (null: nothing): the old outline fades out, the new one in
  point(target) {
    const key = target?.join(' ') ?? '';
    if (key === this.pointKey) return;
    this.pointKey = key;
    this.pointTarget = target?.length ? target : null;
    const old = this.mark;
    if (old) this.fadeMark(old, 0, 140, () => this.dropMark(old));
    const boxes = this.partBoxes(this.pointTarget);
    this.mark = boxes.length ? this.makeMark(boxes) : null;
    if (this.mark) this.fadeMark(this.mark, 1, 180);
  }

  // a change landed here: the outline flares once (on its own, or over the one pointed at), so the eye goes there
  pulse(target) {
    const boxes = this.partBoxes(target);
    if (!boxes.length || !this.active) return;           // (nobody would see it)
    if (this.mark && target.join(' ') === this.pointKey) {
      const m = this.mark;
      if (CALM.matches) return;                           // (it is on screen already)
      m.userData.stop?.();
      m.userData.stop = this.run(520, (t) => this.setMark(m, 1 + 0.9 * Math.sin(Math.PI * t)), () => { m.userData.stop = null; });
      return;
    }
    const m = this.makeMark(boxes);
    // without motion it shows for a moment and goes, with no animation (and no frame hook)
    if (CALM.matches) { this.setMark(m, 1); m.userData.timer = setTimeout(() => this.dropMark(m), 900); return; }
    m.userData.stop = this.run(900, (t) => this.setMark(m, t < 0.2 ? easeOut(t / 0.2) * 1.5 : 1.5 * (1 - easeOut((t - 0.2) / 0.8))),
      () => { m.userData.stop = null; this.dropMark(m); });
  }
}
