// The few browser globals the modules touch when they load, so their logic runs in Node.
import { registerHooks } from 'node:module';

const noop = () => {};
const any = () => new Proxy(function () {}, {
  get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'length' ? 0 : k === Symbol.iterator ? function* () {} : any()),
  set: () => true, apply: () => any(), construct: () => any(),
});
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

define('location', new URL('https://bay2rack.pages.dev/'));
define('history', { state: null, replaceState: (state, _, url) => { location.href = new URL(url, location.href).href; } });
define('localStorage', { getItem: () => null, setItem: noop });
define('matchMedia', () => ({ matches: false, addEventListener: noop }));
define('addEventListener', noop);
define('document', any());
define('window', globalThis);
define('self', globalThis);
define('Worker', class { postMessage() {} addEventListener() {} });

// styles are the bundler's business
registerHooks({ load: (url, context, next) => (/\.css$/.test(url) ? { format: 'module', source: '', shortCircuit: true } : next(url, context)) });
