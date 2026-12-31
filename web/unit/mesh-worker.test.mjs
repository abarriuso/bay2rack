import './page.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strToU8, zipSync } from 'three/addons/libs/fflate.module.js';

const answers = [];
globalThis.postMessage = (m) => answers.push(m);
await import('../src/mesh-worker.js');
const read = (data) => { self.onmessage({ data: { id: answers.length, data } }); return answers.at(-1); };

// two separate tetrahedra, one of each colour
const corner = (x) => [[x, 0, 0], [x + 10, 0, 0], [x, 10, 0], [x, 0, 10]];
const faces = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]];
const model = (extra = '') => `<model><resources><basematerials id="1">
  <base name="a" displaycolor="#FF0000FF"/><base name="b" displaycolor="#00FF00FF"/></basematerials>${extra}
  <object id="2" type="model" pid="1" pindex="0"><mesh><vertices>${[...corner(0), ...corner(50)].map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join('')}</vertices>
  <triangles>${[0, 1].flatMap((k) => faces.map((f) => `<triangle v1="${f[0] + 4 * k}" v2="${f[1] + 4 * k}" v3="${f[2] + 4 * k}"${k ? ' pid="1" p1="1"' : ''}/>`)).join('')}</triangles></mesh></object>
  </resources><build><item objectid="2"/></build></model>`;
const file = (xml) => zipSync({ '3D/3dmodel.model': strToU8(xml) }).buffer;

test('an assembly comes back grouped by colour', () => {
  const { meshes } = read(file(model()));
  assert.deepEqual(meshes.map((m) => m.hex), [0xff0000, 0x00ff00]);
  for (const [k, m] of meshes.entries()) {
    assert.equal(m.position.length, 4 * 9);
    assert.deepEqual([...m.bounds.slice(0, 6)], [50 * k, 0, 0, 50 * k + 10, 10, 10]);
    assert.deepEqual([...m.pieces.tri], [0, 0, 0, 0]);
  }
});

test('the normals are unit vectors that point outwards', () => {
  const [{ position: p, normal: n }] = read(file(model())).meshes;
  for (let i = 0; i < p.length; i += 9) {
    assert.ok(Math.abs(Math.hypot(n[i], n[i + 1], n[i + 2]) - 1) < 1e-6);
    const middle = [0, 1, 2].map((d) => (p[i + d] + p[i + 3 + d] + p[i + 6 + d]) / 3 - 2.5);
    assert.ok(middle[0] * n[i] + middle[1] * n[i + 1] + middle[2] * n[i + 2] > 0);
  }
});

test('two pieces of one colour are told apart', () => {
  const [m] = read(file(model().replaceAll(' pid="1" p1="1"', ''))).meshes;
  assert.deepEqual([...m.pieces.tri], [0, 0, 0, 0, 1, 1, 1, 1]);
  assert.equal(m.pieces.boxes.length, 12);
});

test('what it does not know, or a broken file, is left to the page', () => {
  assert.equal(read(file(model('<components/>'))).meshes, null);
  assert.equal(read(file(model().replace('objectid="2"', 'objectid="9"'))).meshes, null);
  assert.equal(read(new Uint8Array([1, 2, 3]).buffer).meshes, null);
});
