// The 3D view: the build as OpenSCAD made it, lit and shadowed, in the scene the product puts round it; the outlines of
// what a step edits; the camera (a drag, the keys, a glide to a new framing) and its take-over from a film's last
// picture (setShot, blend).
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
import { sliced, afterFrame, CALM } from './dom.js';
import { piecesKnown } from './mesh.js';
import { ViewTools } from './blueprint.js';
import { t } from './i18n.js';

const MAC = /Mac|iPhone|iPad/.test(navigator.userAgentData?.platform ?? navigator.platform ?? '');

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);      // OpenSCAD is Z-up
const FOV = 30;                                 // the view's angle of view (top to bottom), degrees
const VIEW_DIR = new THREE.Vector3(-0.55, -1, 0.6).normalize();   // front-left, from above
const MAX_POLAR = Math.PI / 2 - 0.03;           // the camera's lowest: just above the floor
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeBack = (t) => 1 + 2.6 * (t - 1) ** 3 + 1.6 * (t - 1) ** 2;      // past the end and back: it settles
// the outline of the part a step edits: a little off the surfaces (no z-fighting), a thin line, a faint fill
// a machine that cannot keep up draws fewer pixels while the view moves, a level at a time (pace), and all of them once
// it is still: pixels per CSS pixel at most, samples a pixel, the shadow map's side
const LEVELS = [[2, 4, 2048], [1, 0, 1024], [0.7, 0, 1024]];
const SLOW = 90, SLOW_FRAMES = 4;                        // ms a frame takes, and how many in a row, before it steps down
const MARK_PAD = 1.2, MARK_FILL = 0.05, MARK_LINE = 1.6;
const accent = () => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#1550e0';
const smooth = (t) => t * t * (3 - 2 * t);
const mix = (a, b, k) => a + (b - a) * k;

// scenery: how the product draws what is round the build - { build(data) -> group, steps(data) -> { group, steps },
// merge(group) } (web/README.md)
export class Viewer {
  constructor(el, scenery = null) {
    this.el = el;
    this.scenery = scenery;
    const mobile = matchMedia('(max-width: 900px), (max-height: 480px)').matches;
    // (see through: the studio behind the build is the page's - editor.css, .stage)
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.maxRatio = Math.min(window.devicePixelRatio, mobile ? 1.5 : 2);
    this.renderer.setPixelRatio(this.maxRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.62;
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
    // kept the page from ever going on. Ctrl / ⌘ + wheel zooms - a trackpad's pinch comes as a ctrl wheel too - and the
    // wheel alone with the view on the whole screen. (Listened to before OrbitControls, so it decides each time.)
    canvas.addEventListener('wheel', (e) => {
      const html = document.documentElement.classList;
      const zoom = e.ctrlKey || e.metaKey || html.contains('view-full');
      const c = this.controls;
      if (!c) return;
      c.enableZoom = zoom;
      // (OrbitControls takes a ctrl wheel for a pinch and makes it 10× stronger: a mouse's ctrl notch, ~100, brought
      // back to a pinch's size)
      c.zoomSpeed = e.ctrlKey && (e.deltaMode !== 0 || Math.abs(e.deltaY) >= 40) ? 0.1 : 1;
      if (!zoom && c.enabled) this.wheelHint(el);
    }, { passive: true });
    // (Ctrl / ⌘ + wheel over the view's own keys and labels - the bar under the build, the legend, the corner - zooms
    // the build too: the page under the pointer moves on a plain wheel, and the keys are where it often stops; else the
    // browser zoomed the page, or scrolled it)
    el.closest('.viewer')?.addEventListener('wheel', (e) => {
      if (e.target === canvas || !(e.ctrlKey || e.metaKey) || !this.controls?.enabled) return;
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
    this.controls.addEventListener('start', () => { this.stopFly?.(); this.dragging = this.moved = true; this.kick?.(); });
    this.controls.addEventListener('end', () => { this.dragging = false; this.kick?.(); });

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xa9adb4, 0.8));
    this.key = new THREE.DirectionalLight(0xfff0e2, 2.1);
    this.key.castShadow = true;
    this.key.shadow.mapSize.setScalar(mobile ? 1024 : 2048);   // (phones: a quarter of the shadow work)
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.6;
    this.key.shadow.radius = 5;
    this.scene.add(this.key, this.key.target);
    const rim = new THREE.DirectionalLight(0xdfe8ff, 0.6);
    rim.position.set(1.6, 1.4, 0.8);
    this.scene.add(rim);

    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.16 }));
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);

    this.composer = new EffectComposer(this.renderer,
      new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: mobile ? 0 : 4 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    const output = new OutputPass();
    // (see-through edges: the tones are worked out on the colour itself, not on the colour already dimmed by its alpha -
    // that drew a light line round everything)
    output.material.fragmentShader = output.material.fragmentShader
      .replace(/(gl_FragColor = texture2D\( tDiffuse, vUv \);)/, '$1 gl_FragColor.rgb /= max( gl_FragColor.a, 1e-4 );')
      .replace(/\}\s*$/, 'gl_FragColor.rgb *= gl_FragColor.a; }');
    this.composer.addPass(output);

    this.level = 0;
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
    this.shot = null;         // a film's last camera (setShot), and how far the view has come from it: 0 there, 1 its own
    this.k = 1;
    this.home = null;         // (the view's own camera meanwhile)
    this.insets = { left: 0, top: 0, right: 0, bottom: 0 };
    this.setTheme('light');
    new ResizeObserver(() => this.resize()).observe(el);
    this.resize();
    this.camera.position.set(-300, -500, 300);
    this.wirePicking(canvas);
    this.hooks = [];          // per-frame callbacks (animations)
    this.active = true;       // paused while scrolled out of view
    // the frames: one is asked for only while there is something to draw (dirty, an animation, the camera moving or
    // held); at rest nothing runs at all, not even an empty requestAnimationFrame
    let last = performance.now();
    let frame = 0;
    const loop = (now) => {
      frame = 0;
      // (the graphics card still busy with the frames before: no more on top, or the whole page would wait for them)
      if (this.active && !this.compiling && this.behind()) { this.kick(); return; }
      const dt = Math.min(0.1, Math.max(0, now - last) / 1000);
      last = now;
      if (!this.active) return;                           // (the IntersectionObserver asks again when it is back)
      if (this.compiling) return;                         // (the new model's shaders: the frame before stays)
      // the damping after a drag works per refresh: kept to the same time at 60, 120 or 144 Hz
      this.controls.dampingFactor = 1 - Math.pow(1 - 0.12, Math.max(dt, 1 / 240) * 60);
      for (const f of [...this.hooks]) f(dt);
      // controls.update() is true while the camera moves (dragging, and the damping after it)
      // (between the film's camera and its own: blend has placed it)
      const moved = (this.k < 1 ? false : this.controls.update()) || this.turned;
      this.turned = false;
      const changed = this._dirty || this.hooks.length > 0;
      if (moved || changed) {
        // (the camera alone turned: the shadows are as they were. Something moved: they are drawn again - the whole
        // scene once more, from the light)
        if (changed) this.renderer.shadowMap.needsUpdate = true;
        this._dirty = false;
        this.depthRange();
        if (this.sharp) this.setRatio(LEVELS[this.level][0]);
        this.composer.render();
        this.tools?.place();                              // the blueprint's labels follow (only when it drew)
        this.onDraw?.();
        this.sent();
      }
      if (moved || this._dirty || this.hooks.length || this.dragging) this.kick();
      else if (this.level && !this.sharp) { clearTimeout(rest); rest = setTimeout(sharpen, 250); }
    };
    let rest = 0;
    const sharpen = () => {
      if (frame || this.compiling || !this.active || !this.level) return;
      if (this.behind()) { rest = setTimeout(sharpen, 250); return; }
      this.setRatio(LEVELS[0][0]);
      this.sharp = true;
      this.composer.render();
      this.sent(true);
    };
    this.kick = () => {
      if (frame) return;
      last = Math.max(last, performance.now() - 1000 / 60);   // (after a rest the first step is one frame, not a jump)
      frame = requestAnimationFrame(loop);
    };
    // (its first frame's shaders - the floor, the composer's passes - compiled alongside the page before it is drawn)
    const base = this.compiling = this.prime(() => this.composer.render()).then(() => {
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
      this.scene.environmentIntensity = 0.85;
      pmrem.dispose();
      this.dirty = true;
    })();
    return this.lit;
  }

  // The scene around a build, made ahead a piece at a time, a few ms after each frame: the load that comes with the
  // same scene takes it as it is (show3d)
  async prepareScene(data) {
    if (!this.scenery) return;
    const key = JSON.stringify(data);
    const { group, steps } = this.scenery.steps(data);
    await sliced(steps);                                    // (a few ms of it after each frame)
    // (its meshes' spheres too, which show3d reads: one at a time)
    const meshes = [];
    group.traverse((m) => { if (m.isMesh && !m.geometry.boundingSphere) meshes.push(m); });
    await sliced(meshes.map((m) => () => m.geometry.computeBoundingSphere()));
    // (then drawn in fewer pieces: what looks the same in each part of it, one mesh - scene.js)
    await sliced([() => this.scenery.merge(group)]);
    this.prepared = { key, group };
  }

  // the scene's shaders, compiled alongside the page - as the composer draws them: into its target (no tone mapping
  // there, the output pass does it), not the screen, or they would be other shaders. A few at a time, after each frame: a shader's source built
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
      r.setRenderTarget(this.composer.readBuffer);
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

  // something changed on screen: a frame is asked for
  get dirty() { return this._dirty; }
  set dirty(on) { this._dirty = on; if (on) this.kick?.(); }

  // what the view shows, for screen readers (the canvas is an image to them)
  setLabel(text) {
    this.renderer.domElement.setAttribute('aria-label', text);
  }

  onKey(e) {
    if (this.k < 1) return;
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
    this.moved = true;
    this.camera.position.copy(this.controls.target).add(off);
    this.controls.update();
  }

  setTheme(theme) {
    this.dirty = true;
    this.scene.background = null;                         // (the studio is the page's: .viewer)
    // the outlines take the accent of the theme (the page has switched it already)
    const c = accent();
    for (const m of this.marks) for (const mat of m.userData.mats) mat.color.set(c);
    this.tools?.theme(theme);
  }

  // The frames sent to the graphics card and not finished yet: two at most. How long they take sets the level.
  sent(still = false) {
    const gl = this.renderer.getContext();
    (this.sentFrames ??= []).push({ gl, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), at: performance.now(), still });
    gl.flush();
  }
  behind() {
    const list = this.sentFrames ?? [];
    while (list.length) {
      const { gl, sync, at, still } = list[0];
      const late = performance.now() - at;
      if (sync && late < 20000 && gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED) break;
      if (sync) gl.deleteSync(sync);
      list.shift();
      if (!still) this.pace(late);
    }
    return list.length > 1;
  }
  pace(ms) {
    this.slow = ms > SLOW ? (this.slow ?? 0) + Math.min(4, ms / SLOW) : 0;
    if (this.slow < SLOW_FRAMES || this.level === LEVELS.length - 1) return;
    this.slow = 0;
    this.setLevel(ms > 4 * SLOW ? LEVELS.length - 1 : this.level + 1);
  }
  setRatio(ratio) {
    const r = Math.min(ratio, this.maxRatio);
    this.sharp = false;
    this.renderer.setPixelRatio(r);
    this.composer.setPixelRatio(r);
  }
  setLevel(level) {
    this.level = level;
    const [ratio, samples, shadow] = LEVELS[level];
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) { rt.samples = Math.min(rt.samples, samples); rt.dispose(); }
    this.setRatio(ratio);
    this.key.shadow.mapSize.setScalar(Math.min(this.key.shadow.mapSize.x, shadow));
    this.key.shadow.map?.dispose();
    this.key.shadow.map = null;
    this.dirty = true;
  }

  resize() {
    this.dirty = true;
    const w = Math.max(this.el.clientWidth, 1);
    const h = Math.max(this.el.clientHeight, 1);
    const same = w === this.size?.[0] && h === this.size?.[1];
    if (!same) {
      this.size = [w, h];
      this.renderer.setSize(w, h, false);
      this.composer.setSize(w, h);
    }
    if (this.k < 1) this.blend(this.k); else this.lens(FOV, this.area());
    // (new buffers are empty: drawn now, before the page is, or the view would blink)
    if (!same && this.model && !this.compiling) this.composer.render();
  }

  // ---------------------------------------------------------------- the picture's frame
  // The part of the view that nothing of the page covers (setInsets: the header, the panel): what the camera frames and
  // turns about. In px of the view.
  area() {
    const [w, h] = this.size, i = this.insets;
    return { x: i.left, y: i.top, w: Math.max(40, w - i.left - i.right), h: Math.max(40, h - i.top - i.bottom) };
  }
  setInsets(insets) {
    const was = JSON.stringify(this.insets);
    this.insets = { left: 0, top: 0, right: 0, bottom: 0, ...insets };
    if (JSON.stringify(this.insets) === was) return;
    this.resize();
    if (this.model && !this.moved) this.fit();
  }
  // where the horizon is, in px from the top of the view (the studio behind the build is the page's: it follows this)
  horizon() {
    const ahead = this.camera.getWorldDirection(new THREE.Vector3()).setZ(0);
    if (ahead.lengthSq() < 1e-4) return -this.size[1];
    const at = ahead.normalize().multiplyScalar(1e6).add(this.camera.position).project(this.camera);
    return (1 - at.y) / 2 * this.size[1];
  }
  // the angle of view, top to bottom, of a frame that may be smaller or larger than the view, and off its middle
  lens(fov, { x, y, w, h }) {
    const cam = this.camera;
    cam.fov = fov;
    cam.aspect = w / h;
    cam.setViewOffset(w, h, -x, -y, ...this.size);        // (it updates the projection)
  }

  // ---------------------------------------------------------------- from a film's last picture
  // shot: { eye, target (mm), fov, rect(w, h) -> the film's picture on the view, in px }. blend(k): the camera between
  // that one and the view's own - 0 the film's, to the pixel, 1 the view's, which the visitor can turn again.
  setShot(shot) { this.shot = shot; }
  blend(k) {
    if (!this.shot) return;
    const cam = this.camera, c = this.controls;
    if (k >= 1) {
      if (this.k >= 1) return;
      this.k = 1;
      const to = this.home;
      this.home = null;
      if (to) { cam.position.copy(to.eye); c.target.copy(to.target); }
      this.limits(true);
      c.enabled = true;
      this.lens(FOV, this.area());
      c.update();
      this.dirty = true;
      return;
    }
    if (this.k >= 1) {
      const goal = this.goal;                             // (on its way somewhere: that is its own place)
      this.stopFly?.();
      this.home = goal ?? { eye: cam.position.clone(), target: c.target.clone() };
      this.limits(false);
      c.enabled = false;
    }
    this.k = k;
    const e = smooth(k), s = this.shot, a = s.rect(...this.size), b = this.area();
    cam.position.lerpVectors(s.eye, this.home.eye, e);
    c.target.lerpVectors(s.target, this.home.target, e);
    cam.lookAt(c.target);
    // (the tangent, not the angle: the picture grows evenly)
    const tan = (deg) => Math.tan(THREE.MathUtils.degToRad(deg / 2));
    this.lens(THREE.MathUtils.radToDeg(Math.atan(mix(tan(s.fov), tan(FOV), e))) * 2,
      { x: mix(a.x, b.x, e), y: mix(a.y, b.y, e), w: mix(a.w, b.w, e), h: mix(a.h, b.h, e) });
    this.turned = true;
    this.kick?.();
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
    // another build comes in apart and puts itself together (blueprint.js); an edit settles into place
    if (!this.tools?.loaded(opts.keepView) && this.k >= 1) this.arrive(obj, opts.keepView);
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

  // several named pieces (saved as one GLB, dev only): items = [{ name, buffer, ext }]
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
      this.extras = made ?? this.scenery?.build(scene) ?? new THREE.Group();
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
      if (this.compiling !== job) return;
      this.compiling = null;
      this.dirty = true;
      dispatchEvent(new Event('editor:model'));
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
    if (!keepView) this.fit();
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
  // far that the build is a dot or gone, never inside a part. Off on the way from a film's camera (blend).
  limits(on = true) {
    const c = this.controls;
    this.unbound = !on;
    c.minPolarAngle = on ? 0.02 : 0;
    c.maxPolarAngle = on ? MAX_POLAR : Math.PI;
    c.minDistance = on ? this.reach[0] : 0;
    c.maxDistance = on ? this.reach[1] : Infinity;
  }

  fit(box = this.focus ?? this.whole) {
    this.dirty = true;
    const pose = this.fitPose(box);
    if (!pose) return;
    // (as far as twice the view of the whole scene, as near as a hand's width)
    const all = this.fitPose(this.whole) ?? pose;
    this.reach = [8, Math.max(all.eye.distanceTo(all.target), pose.eye.distanceTo(pose.target)) * 2];
    if (!this.unbound) this.limits(true);
    this.moved = false;
    // (far enough for the film's camera too)
    this.camera.near = pose.near;
    this.camera.far = Math.max(pose.far, this.shot ? 60000 : 0);
    this.camera.updateProjectionMatrix();
    if (this.k < 1) { this.home = { eye: pose.eye, target: pose.target }; this.flown = true; this.blend(this.k); return; }
    this.flyTo(pose.eye, pose.target);
  }

  // where fit() puts the camera (at the view's own angle of view, FOV, and shape)
  fitPose(box = this.focus ?? this.whole) {
    if (!box) return null;
    const { w, h } = this.area(), aspect = w / h;
    const center = box.getCenter(new THREE.Vector3());
    const radius = box.getBoundingSphere(new THREE.Sphere()).radius;
    // the narrower of the two angles of view: a view taller than wide (a portrait window, a zoomed-out page) frames
    // by its width, else the sides of the model are cut
    const vHalf = THREE.MathUtils.degToRad(FOV / 2);
    const half = Math.min(vHalf, Math.atan(Math.tan(vHalf) * aspect));
    const dist = radius / Math.sin(half) * (box === this.focus ? 1.2 : 0.85);
    return { eye: center.clone().addScaledVector(VIEW_DIR, dist), target: center, near: dist / 100, far: dist * 30 };
  }

  // the camera glides to a view instead of jumping; the first time it comes in from further out, turning.
  // A drag or a key takes over at once.
  flyTo(eye, target) {
    this.stopFly?.();
    const first = !this.flown;
    this.flown = true;
    const from = first ? target.clone().add(eye.clone().sub(target).multiplyScalar(1.3).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -0.45))
      : this.camera.position.clone();
    const fromT = first ? target.clone() : this.controls.target.clone();
    const goal = { eye: eye.clone(), target: target.clone() };
    const stop = this.run(first ? 1100 : 480, (t) => {
      const k = easeOut(t);
      this.camera.position.lerpVectors(from, eye, k);
      this.controls.target.lerpVectors(fromT, target, k);
      this.controls.update();
    }, () => { this.stopFly = this.goal = null; });
    if (CALM.matches) return;
    this.goal = goal;
    this.stopFly = () => { stop(); this.stopFly = this.goal = null; };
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
  // target: a list of part names -> boxes [[x0, y0, z0], [x1, y1, z1]], from the parts the model reports with its scene
  // (none for a single piece): 'front' (one box), 'zones' (all of a list), 'zone:2' (one of it), 'units' (each
  // [units tall, box]: one box round the stack, they touch)
  partBoxes(target) {
    const p = this.parts;
    if (!p || !target?.length) return [];
    const isBox = (b) => Array.isArray(b?.[0]) && typeof b[0][0] === 'number';
    const boxOf = (b) => (typeof b?.[0] === 'number' ? b[1] : b);
    const out = [];
    for (const t of target) {
      const [what, i] = t.split(':');
      const of = i == null ? p[what] : p[what + 's']?.[i];
      if (!of?.length) continue;
      if (what === 'units') {
        const bs = of.map(boxOf);
        out.push([[0, 1, 2].map((a) => Math.min(...bs.map((b) => b[0][a]))), [0, 1, 2].map((a) => Math.max(...bs.map((b) => b[1][a])))]);
      } else if (i != null) out.push(boxOf(of));
      else if (isBox(of)) out.push(of);
      else out.push(...of.map(boxOf));
    }
    return out;
  }

  // The part under a point of the view: the nearest unit, zone... the ray goes through, else the front as a whole
  partAt(x, y) {
    if (!this.parts || this.k < 1 || this.tools?.explode.apart) return null;
    const ray = this.ray ??= new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(x / this.size[0] * 2 - 1, 1 - y / this.size[1] * 2), this.camera);
    let best = null, near = Infinity;
    for (const [name, of] of Object.entries(this.parts)) {
      const one = Array.isArray(of?.[0]) && typeof of[0][0] === 'number' && of[0].length === 3;
      const keys = one ? [name] : (of ?? []).map((_, i) => `${name.replace(/s$/, '')}:${i}`);
      for (const key of keys) {
        const [b] = this.partBoxes([key]);
        const hit = b && ray.ray.intersectBox(new THREE.Box3(new THREE.Vector3(...b[0]), new THREE.Vector3(...b[1])), new THREE.Vector3());
        if (!hit) continue;
        const d = hit.distanceTo(ray.ray.origin) + (key === 'front' ? 1e6 : 0);
        if (d < near) { near = d; best = key; }
      }
    }
    return best;
  }

  // A part under the mouse is outlined; a click on it (not a drag) opens the step that changes it (onPick)
  wirePicking(canvas) {
    let down = null, queued = null;
    const at = (e) => { const r = canvas.getBoundingClientRect(); return this.partAt(e.clientX - r.left, e.clientY - r.top); };
    canvas.addEventListener('pointerdown', (e) => { down = e.isPrimary && e.button === 0 ? [e.clientX, e.clientY] : null; });
    canvas.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const part = at(e);
      if (part) this.onPick?.(part);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      if (!queued) requestAnimationFrame(() => {
        const part = at(queued);
        queued = null;
        canvas.style.cursor = part ? 'pointer' : '';
        this.point(part && part !== 'front' ? [part] : null);
      });
      queued = e;
    });
    canvas.addEventListener('pointerleave', () => { if (!queued) this.point(null); });
  }

  // a thin outline and a faint fill round each box, in the accent colour, starting invisible
  makeMark(boxes) {
    const c = accent();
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
