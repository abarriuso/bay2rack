// The model's list of what is needed, sorted for a shopping trip: to buy, to print, tools, the devices you bring.
import { t } from '../core/i18n.js';
import { num } from '../core/dom.js';
import { bomText } from './help.js';
import { kitList, pieceLabel } from './kit.js';

const HEX_KEY = {
  button: { M3: 2, M4: 2.5, M5: 3, M6: 4, '6-32': '5/64"', '10-32': '1/8"', '12-24': '5/32"' },
  countersunk: { M3: 2, M4: 2.5, M5: 3, M6: 4, '6-32': '5/64"', '10-32': '1/8"', '12-24': '5/32"' },
  socket: { M3: 2.5, M4: 3, M5: 4, M6: 5, '6-32': '7/64"', '10-32': '5/32"', '12-24': '5/32"' },
};

// lines: as the model writes them, in English -> [[title, lines]]
export function shopping(lines, v) {
  const devices = lines.filter((b) => /^(devices|cables and power) /.test(b));
  const printed = lines.filter((b) => /^(rear slots:|keystones: \d+ x printed)/.test(b));
  const buy = lines.filter((b) => !devices.includes(b) && !printed.includes(b));
  // the tools, from what the screws and their fixings are
  const all = buy.join('\n');
  const inserts = [...new Set([...all.matchAll(/x (M[\d.]+|#?\d+-\d+) heat-set insert/g)].map((m) => m[1]))];
  const keys = new Set();
  for (const m of all.matchAll(/x (M\d|\d+-\d+) x \S+ (button head|socket head|countersunk)/g)) {
    const k = HEX_KEY[m[2].split(' ')[0]]?.[m[1]];
    if (k) keys.add(typeof k === 'number' ? `${num(k)} mm` : k);
  }
  const tools = [
    inserts.length ? t('tool_iron', { s: inserts.join(', ') }) : null,
    keys.size ? t('tool_hex', { s: [...keys].join(', ') }) : null,
    /pan head/.test(all) ? t('tool_phillips') : null,
    /(hex|square) nut|screw \+ nut/.test(all) ? t('tool_spanner') : null,
    /cable tie/.test(all) ? t('tool_cutters') : null,
  ].filter(Boolean);
  // what the kit prints, when the whole build is on screen (it includes the printed covers and brackets of the list)
  const pieces = v.part === 'assembly' ? kitList(v).map((f) => pieceLabel(f, v)) : printed.map(bomText);
  return [[t('bom_buy'), buy.map(bomText)], [t('bom_tools'), tools], [t('bom_devices'), devices.map(bomText)], [t('bom_print'), pieces]];
}
