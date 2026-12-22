# The web

The page at [bay2rack.pages.dev](https://bay2rack.pages.dev/): a film, and an editor that turns an OpenSCAD model into
STL files in the browser.

```
pnpm install
pnpm dev          # http://localhost:5173
pnpm build        # dist/
pnpm test:e2e     # after a build; PW_CHANNEL=msedge uses the installed Edge
```

## What is where

| Folder | What it is | May import from |
| --- | --- | --- |
| `src/core/` | The editor, for any OpenSCAD model with Customizer comments: panel, 3D view, undo, links, kit | `core/` only |
| `src/bay2rack/` | The product: what the editor edits here (settings, steps, pieces, cases, texts) | `core/` |
| `src/page/` | The page round it: header, film, the way from the film to the 3D view | both |

`tests/core.spec.js` fails if the core imports a product or names one.

## Another product

For example, racks of 6 and 10 inches. The 6 inch rack here lives in the bays of a PC case, and that is all in
`src/bay2rack/`; the core knows nothing of bays.

1. Copy `src/bay2rack/` to `src/<product>/` and change what it says in `index.js`: one object with the fields below.
2. Put the model in `../src/<product>.scad`, with a `<product>.json` of presets beside it.
3. Write the texts in its `strings.js`, in English and Spanish. Those of the editor itself are in `core/strings.js`.
4. Point the page at it: the imports of `src/page/main.js`, and `texts` and `EXAMPLES` in `vite.config.js` and
   `scripts/copy-assets.mjs`.
5. The film belongs to Bay2Rack. Without one, leave `docs/scroll/` out: the page then opens on the editor.

### What it shares

Both can use as they are: the panel, tabs and steps, the 3D view, the drawing with measurements, the exploded view,
undo, saved builds, links, sharing, the kit with its shopping list, sounds, themes and languages. The rows of a rack
are worth sharing too: `contentsEditor` (`bay2rack/editors.js`) and `placeMods` (`bay2rack/model.js`) count in units of
44.45 mm whatever the width.

What each one has of its own: the width of the rack and its devices, what it is mounted in, the strip that is left over
in the bays, the cases of the 3D view, the ready-made builds.

### The fields

The model and its settings

| Field | |
| --- | --- |
| `id` | Folder of the kit, name of the files |
| `name`, `site`, `repo`, `licence`, `guide` | For the shared picture and the kit's README. `guide`: `{ en, es }` |
| `source` | The `.scad` file |
| `start` | Settings of the first look, over the model's defaults |
| `renamed` | Optional. `{ parameter: { old: new } }`, for links made before a choice changed name |
| `normalize(values, patch)` | Optional. After each change: moves a choice that no longer works to one that does |
| `builds`, `buildKeys`, `slug(key)` | Ready-made builds, the settings any of them resets, and their address under `/m/` |

The editor

| Field | |
| --- | --- |
| `tabs` | Keys of the tabs, in order. Their names are the texts `tab_<key>`. The last tab, the kit, is the core's |
| `steps(values)` | List of `{ tab, key, body, fold, summary, target, owns }`. `body()` gives the controls (`core/widgets.js`) |
| `help` | Functions with the help texts: `step`, `option`, `param`, `paramLabel`, `optionLabel`, `warning`, `bom` |
| `ui` | View settings kept in the browser. `v` is their version: raise it to forget the old ones |
| `filaments` | `{ name: [frame, panels, modules] }`, three close colours |

The kit

| Field | |
| --- | --- |
| `pieces(values, withTests)` | List of `{ name, qty, part }`. `part`: the settings that make that piece |
| `pieceKeys` | Settings that only say which piece it is |
| `pieceLabel(piece, values)` | Its name |
| `shopping(lines, values)` | The model's `BOM` lines, as groups to show |
| `zipName(values, testsOnly)` | Name of the download |
| `prebuilt(values, catalog)` | Optional. STL files already made for these settings |

The 3D view

| Field | |
| --- | --- |
| `scene()` | Loads what is drawn round the build: `build(data)`, `steps(data)`, `merge(group)` |
| `dress(scene)` | Optional. Last changes to the `SCENE` data before it is drawn |
| `focus(values)` | The box, in mm, that the camera frames |
| `viewKey(values)` | When this changes, the camera frames the build anew |
| `describe(values)` | The build in words, for screen readers and the saved builds |
| `legend(list, scene)` | Optional. Fills the legend |
| `drawing()` | A line under the title of the drawing |
| `onEchoes(echoes)` | Optional. Reads the model's messages; `true` if the steps change with them |
| `quietNote(line)` | Optional. Notes of the model that need no warning |
| `card(values)` | The picture to share: `{ file, alt, rows }` |

### What the model says

The editor reads these `echo` lines of the `.scad`:

| Line | |
| --- | --- |
| `BOM \| text` | Something to buy |
| `WARNING: text`, `NOTE: text` | Shown under Checks |
| `SCENE {json}` | What to draw round the build, and where its parts are |

Printed parts have fixed colours so that the view can tell them apart and paint them: see `PRINT_A`, `PRINT_B` and
`PRINT_C` in the model and `materialFor` in `core/materials.js`.
