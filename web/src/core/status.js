// What the editor says: the status line over the 3D view, and the polite messages for a screen reader.
import { $ } from './dom.js';

// The line is on screen while the engine works and when something is wrong; a render that came is seen, not told. It is
// not read out at every render either: only what matters goes to the screen reader, through #announce.
export function setStatus(text, kind = '', say = kind === 'error') {
  const s = $('#status');
  s.textContent = text;
  s.className = 'status ' + kind;
  if (say) announce(text);
  $('.viewer').classList.toggle('busy', kind === 'busy');         // (a line runs along the view while it works)
}

// (the same text twice in a row is said again)
export function announce(text) {
  const a = $('#announce');
  a.textContent = '';
  requestAnimationFrame(() => { a.textContent = text; });
}
