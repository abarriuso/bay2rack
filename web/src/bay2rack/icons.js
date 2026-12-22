// Small pictograms of the choices (side and front views), in currentColor and the accent.
const svg = (body) => `<svg viewBox="0 0 64 44" aria-hidden="true">${body}</svg>`;
const bays = '<path d="M6 6h52M6 38h52" stroke="currentColor" stroke-width="1.2" opacity=".45"/>';
const row = (y, hgt, on = true) => `<rect x="14" y="${y}" width="36" height="${hgt}" rx="1.5" fill="${on ? 'var(--accent)' : 'currentColor'}"${on ? '' : ' opacity=".25"'}/>`;

export const ICONS = {
  // side view: the front of the case, a thin frame behind the panels
  plate: svg(`<path d="M30 4v36" stroke="currentColor" stroke-width="1.5" opacity=".5"/>
    <rect x="31" y="9" width="24" height="26" rx="1.5" fill="currentColor" opacity=".18"/>
    <rect x="27" y="7" width="4" height="30" rx="1" fill="var(--accent)"/>
    <rect x="23" y="8" width="3" height="28" rx="1" fill="currentColor" opacity=".65"/>`),
  // side view: a thick bezel that fills the plastic front, flush with it
  bezel: svg(`<path d="M20 4v8M20 32v8" stroke="currentColor" stroke-width="5" opacity=".35"/>
    <rect x="31" y="9" width="24" height="26" rx="1.5" fill="currentColor" opacity=".18"/>
    <rect x="18" y="12" width="13" height="20" rx="1.5" fill="var(--accent)"/>
    <rect x="15" y="13" width="3" height="18" rx="1" fill="currentColor" opacity=".65"/>`),
  // front views: panels inside the bays and a strip; taller panels that cross the bay lines
  flush: svg(bays + row(8, 8, false) + row(18, 8.5) + row(28, 8.5)),
  overhang: svg(bays + row(3, 12) + row(16, 12) + row(29, 12)),
  // front views without a rack: a fan, a row of sockets
  panel: svg(`${bays}${row(8, 28, false)}<circle cx="27" cy="22" r="8.5" fill="none" stroke="var(--accent)" stroke-width="2.5"/>
    <circle cx="27" cy="22" r="2.5" fill="var(--accent)"/><circle cx="43" cy="17" r="2.5" fill="var(--accent)"/><circle cx="43" cy="27" r="2.5" fill="var(--accent)"/>`),
  sockets: svg(`${bays}${row(12, 20, false)}${[17.5, 25.5, 33.5, 41.5].map((x) => `<rect x="${x}" y="18" width="5.5" height="7" rx="1" fill="var(--accent)"/>`).join('')}`),
};
