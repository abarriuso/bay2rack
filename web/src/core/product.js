// The product the editor is for. The core (this folder) draws and runs an editor for any OpenSCAD model with
// Customizer annotations; what it is an editor OF comes from here, registered once by the page (page/main.js).
// Nothing in core/ imports from a product folder: tests/core.spec.js checks it. The whole contract, field by field, is
// in web/README.md.
export const product = {};
export const useProduct = (definition) => Object.assign(product, definition);
