// The editor's core is for any product (web/README.md): nothing in it comes from one, nothing in it names one, and the
// product here gives all that the core asks for. No browser needed.
import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { texts as core } from '../src/core/strings.js';
import { texts as own } from '../src/bay2rack/strings.js';

const dir = fileURLToPath(new URL('../src/', import.meta.url));
const files = (d) => readdirSync(dir + d).map((name) => [`${d}/${name}`, readFileSync(`${dir}${d}/${name}`, 'utf8')]);

test('the core imports nothing from outside itself but packages', () => {
  for (const [name, code] of files('core')) {
    const out = [...code.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)].map((m) => m[1]).filter((p) => !p.startsWith('./'));
    expect(out, name).toEqual([]);
  }
});

test('the core does not name the product or its parts', () => {
  for (const [name, code] of files('core')) expect(code.match(/bay2rack|homelab|keystone|\bbays?\b/gi) ?? [], name).toEqual([]);
});

test('the product gives every field the core reads, and the README lists them', () => {
  const read = new Set(files('core').flatMap(([, code]) => [...code.matchAll(/\bproduct\.(\w+)/g)].map((m) => m[1]).filter((k) => k !== 'js')));
  const def = readFileSync(`${dir}bay2rack/index.js`, 'utf8').split('export const bay2rack = {')[1];
  const readme = readFileSync(`${dir}../README.md`, 'utf8');
  for (const k of read) {
    expect(def, k).toMatch(new RegExp(`^  ${k}[,:(]`, 'm'));
    expect(readme, k).toMatch(new RegExp(`\`${k}[\`(]`));
  }
});

test('both languages have the same texts, and no text is in the core and in the product', () => {
  // (sockets with the same name in both, and the OpenSCAD file's own headings, which are English already)
  const only = (a, b) => Object.keys(a).filter((k) => !(k in b) && !/^port_s_|^sec:/.test(k));
  for (const texts of [core, own]) {
    expect(only(texts.en, texts.es)).toEqual([]);
    expect(only(texts.es, texts.en)).toEqual([]);
  }
  expect(Object.keys(core.en).filter((k) => k in own.en)).toEqual([]);
});
