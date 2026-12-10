# Pipeline Config Studio

A first-draft visual generator for directed pipeline configuration files. Drop
objects from a floating library onto a canvas, wire them together, edit their
properties, and export the result as YAML or JSON.

The application is built with **Solid 2**, **headless Ark UI**, and **pnpm**.
It uses a small compatibility layer so Ark UI 5 (which is compiled against
Solid 1.x) can run on Solid 2 without affecting application code.

## Status

This is an intentionally small first draft. The object model, graph editing,
and dynamic property UI are real; the pipeline is not executed, expressions are
stored as text placeholders, and configuration is generated locally in the
browser. Later specifications can replace these placeholders without changing
the overall architecture.

## Quick start

```bash
pnpm install
pnpm dev
```

Open the URL printed by Vite (default `http://localhost:3000`).

| Script               | Purpose                                  |
| -------------------- | ---------------------------------------- |
| `pnpm dev`           | Start the Vite development server        |
| `pnpm build`         | Build the static site into `dist/client` |
| `pnpm preview`       | Preview the production build             |
| `pnpm typecheck`     | Run `tsc --noEmit`                       |
| `pnpm lint`          | Run Oxlint with the Solid 2 rule set     |
| `pnpm format`        | Format the repository with Prettier      |
| `pnpm format:check`  | Verify formatting without writing files  |
| `pnpm test`          | Run the Vitest suite once                |
| `pnpm test:watch`    | Run Vitest in watch mode                 |
| `pnpm test:coverage` | Collect V8 coverage for the test suite   |

## UI layout

- **Canvas** — the full workspace. It starts empty; objects are dragged here
  from the library. The canvas is unbounded, so objects can be placed anywhere
  and reached again by panning. Scroll to zoom and drag the background to pan.
- **Object library** — a floating, collapsible Ark UI tree grouped by the role
  derived from each object's slots: Sources, Transforms, and Sinks. Every
  non-built-in object in the loaded schema appears automatically. Each row
  shows its capacity as a compact badge (`1→1`, `3→1`, and so on); multi-slot
  objects get a highlighted badge and icon ring so they stand apart from
  single-slot objects. Dragging uses pointer tracking rather than native HTML5
  drag-and-drop, so the same gesture works in older Chromium, Firefox, and
  touch browsers.
- **Inspector** — a floating panel for the selected object. It renders the slot
  range and the required and optional fields declared by the schema.
- **Connection toolbar** — a floating bottom toolbar with three modes:
    - **Arrange** — drag objects and select them for editing. Click a link to
      select it; a small × button appears on the link to delete it. Clicking the
      canvas clears the selection.
    - **Link** — click an object with a free output slot, then a compatible
      object with a free input slot.
    - **Unlink** — click a highlighted link in the canvas to remove it.
- **Tidy up** — reflows each connected group using its links, with columns by
  graph depth and crossing-minimizing order within each column.
- **Export YAML** — opens a dialog with the generated configuration. The same
  data can be copied to the clipboard or downloaded as `pipeline.yaml`.
- **Settings** — a dialog with workspace toggles, a theme selector, and schema
  controls:
    - **Theme** follows the system appearance or forces light or dark. The
      choice is remembered for the next visit.
    - **Snap to grid** aligns dropped and dragged objects to the 24 px grid.
    - **Horizontal / vertical links** routes links as right-angled segments
      instead of curves.
    - **Acyclic graph only** rejects links that would close a loop while it is
      enabled. Disabling it permits feedback loops; re-enabling it keeps any
      existing loop on the canvas but highlights the loop's links and objects
      as invalid until one of the links is removed. The toggles live for the
      session and do not change the pipeline contents.
    - **Object schema** shows the active schema, uploads a YAML or JSON schema
      document, loads the bundled PAL example, or restores the default schema.
      A successful upload replaces the object library and remaps the canvas:
      nodes whose type id is still declared are rebound to the new definition,
      and nodes whose type disappeared are removed with their links. A document
      that fails validation is reported inline and leaves the current library
      untouched.

The toolbar reports rejected operations (duplicate links, cycles, missing
ports) inline. `Esc` returns to Arrange mode.

## Architecture

```text
src/
├── App.tsx                     application shell and layout
├── App.css                     layout, canvas, panels, and toolbar styles
├── Document.tsx                static HTML shell and document metadata
├── compat/                     Solid 1.x compatibility layer for Ark UI
├── components/
│   ├── Canvas.tsx              drop target, SVG links, node rendering
│   ├── ConnectionToolbar.tsx   manual link editing controls
│   ├── ExportDialog.tsx        Ark UI dialog with YAML output
│   ├── Inspector.tsx           selected object editor
│   ├── NodeCard.tsx            draggable object card and ports
│   ├── Palette.tsx             Ark UI tree of available object types
│   ├── PropertyField.tsx       dynamic property controls
│   ├── SettingsDialog.tsx      theme, workspace toggles, and schema upload
│   ├── ark-ui.ts               typed façade around Ark UI components
│   └── drag-drop.ts            pointer-driven palette dragging and drag payloads
├── domain/
│   ├── config.ts               graph -> configuration serialization
│   ├── connection-tool.ts      link-editing state machine
│   ├── graph.ts                ports, edges, auto-linking, cycle detection
│   ├── layout.ts               column reflow for the Tidy up action
│   ├── node.ts                 immutable configured node instances
│   ├── object-type.ts          schema types, validation, and loaders
│   ├── pipeline.ts             reactive pipeline controller
│   ├── schema.ts               active schema controller and presets
│   ├── settings.ts             grid, link routing, acyclic, and theme preferences
│   └── theme.ts                light/dark/system resolution and document theming
├── examples/
│   └── pal-schema.yaml         bundled PAL schema example
└── schema/                     data-driven pipeline definitions
    └── default-schema.yaml     default object schema
```

The domain layer has no UI dependencies. Components read signals from the
pipeline controller and call its actions; the controller owns all graph state.

## Object model

Every available object is constructed from a YAML or JSON schema document under
`src/schema/`. Files are loaded eagerly with `import.meta.glob`; every file
contributes an `objects` array, so adding an object is a schema edit rather than
a code change. The default schema (`src/schema/default-schema.yaml`) illustrates
the shape:

```yaml
version: 1
name: Default pipeline schema
objects:
    - type: map
      name: Map Fields
      description: Reshape records with a mapping expression.
      icon: ⇄
      color: '#f97316'
      inputs:
          min: 1
          max: 1
      outputs:
          min: 1
          max: 1
      required:
          - name: expression
            label: Mapping expression
            type: text
            default: '({ id: item.id, name: item.title })'
            description: Expression that returns the output record.
      optional:
          - name: drop_unmapped
            label: Drop unmapped fields
            type: boolean
            default: true
```

### Roles and slots

Roles are derived from the slot ranges, not declared in the schema:

| Slot ranges                             | Role        | Purpose              |
| --------------------------------------- | ----------- | -------------------- |
| `inputs.max: 0`                         | `source`    | Pipeline entry point |
| `outputs.max: 0`                        | `sink`      | Pipeline exit point  |
| both `inputs.max` and `outputs.max` > 0 | `transform` | Processing step      |

`min` is the number of links an object needs before it is complete; `max` is the
number of links it can carry. For example, `join` requires two input links,
`split` can fan out to two outputs, and a sink requires an input. The canvas
draws one dot per declared slot — filled when linked, hollow when free — and
flags objects whose link counts fall outside the declared range. Node cards and
palette rows also carry a compact capacity badge; any type whose `max` exceeds
one in either direction is highlighted as multi-slot, and node cards widen
their colour rail.

Links always leave the right edge of an object and arrive on the left edge. Each
link gets its own dot in a column along that edge. A link is stroked with a
gradient that runs from the source object's colour at its output slot to the
target object's colour at its input slot. Links are cubic curves by default;
the Settings dialog can switch them to orthogonal routing, where forward links
turn at the horizontal midpoint and short or backward links detour through a
stub on each side.

`ObjectType` is a single dynamically constructed class. It validates the schema,
derives the role from the slot ranges, exposes required and optional fields,
creates defaults, coerces values, and validates both field values and link
counts. `ObjectTypeRegistry` owns the loaded types and groups them for the
library by derived role.

The Settings dialog can replace the active registry at runtime. A schema is
parsed with the same YAML/JSON parser as the checked-in files and validated by
constructing a complete registry before it is activated, so a malformed upload
cannot destroy the current library. The bundled `src/examples/pal-schema.yaml`
is a PAL search schema subset that can be loaded with **Load PAL example**; it
contains complete input, dedispersion, TDR, FFA, FDAJ, distiller, aggregator,
writer, and candidate objects.

### Fields

Fields are split into `required` and `optional` lists. Every field needs a
machine `name` and a data `type`; the optional `label` defaults to the name.
Each definition can also provide `placeholder`, `description`, `default`, and
number `min`/`max`/`step` values.

The inspector supports `string`, `text`, `password`, `number`, `boolean`,
`select`, and `json`.

Validation is intentionally lightweight: required values, numeric ranges,
valid JSON, select membership, and the declared slot range. Invalid objects do
not disappear; they are surfaced on the card and in the inspector so the user
can finish the configuration. Invalid objects get a red border and warning
glow, and links attached to an invalid object are drawn as dashed red lines.

### Reserved endpoint identifiers

`builtin.source` and `builtin.sink` are defined in code rather than YAML and are
excluded from the object library. They are reserved as the `entry` and `exit`
identifiers in exported configuration, but they are not placed on the canvas:
the editor starts with an empty graph.

## Nodes and graph rules

`PipelineNode` is immutable. Moving, renaming, or editing a property returns a
new node instance, which is stored in a Solid signal by
`create_pipeline_controller`.

An edge is a simple `{ id, from, to }` record. While **Acyclic graph only** is
enabled (the default), the graph stays acyclic by checking reachability before
inserting a link. With the toggle off, feedback loops are allowed; the controller
finds every edge that closes a loop and the nodes on it so the canvas can
highlight them without deleting the links.

### Automatic links

Dropping a new object calls `auto_connect`:

1. If the new object accepts input, find the nearest upstream object whose
   output port is within the snap radius of its input port and has a free output
   slot.
2. If the new object accepts output, find the nearest downstream object whose
   input port is within the snap radius of its output port and has a free input
   slot.
3. Remove a direct upstream-to-downstream edge when the new object replaces it,
   so the freed slot can be reused.
4. Reject edges that would create a cycle (automatic links never build loops,
   even when **Acyclic graph only** is disabled).

Only slots the schema exposes are used: an object with `inputs.max: 0` never
gets an incoming link, and one with `outputs.max: 0` never gets an outgoing one.
Objects with no eligible neighbour stay unlinked, so the first dropped object
simply sits on the empty canvas; its free slots are shown as hollow dots.
Additional incoming or outgoing links are added in Link mode until the maximum
slot count is reached.

### Insertion layout

When a new object is dropped too close to objects in the same row, the canvas
makes room for it instead of letting the cards overlap. Neighbouring objects are
pushed left or right until the minimum gap is restored, and those pushes cascade
through the rest of the row. The new object keeps its drop position, so it is
squeezed into the gap between existing objects.

When Snap to grid is enabled, dropped objects and dragged positions round the
card's top-left corner to the nearest 24 px grid line. The canvas dot grid uses
the same step, so objects line up with the visible grid at any zoom level.

Link dots are ordered by the position of the object at the other end of the
link. Higher targets leave from higher output dots and enter higher input dots,
which keeps fan-in and fan-out links from crossing each other.

### Tidy up

Tidy up is link-aware rather than a plain grid:

1. The graph is split into weakly connected groups. Each group is laid out on
   its own, so unrelated pipelines do not interleave.
2. Inside a group, objects are assigned left-to-right columns by link depth.
3. The order inside every column is refined with alternating upstream and
   downstream sweeps, using the positions of linked objects on both sides.
   This keeps links short and reduces crossings.
4. Objects with no links are placed in a separate grid instead of being forced
   into the flow.

### Manual links

The Link mode uses the same port and capacity rules as auto-linking. A manual
link is rejected when:

- either object is missing;
- the source has no output slot or the target has no input slot;
- the source or target has already used all of its slots;
- the objects are the same;
- the link already exists;
- the objects are already connected indirectly;
- the link would create a cycle while **Acyclic graph only** is enabled.

Unlink mode removes a stored edge by id. Deleting an object also removes its
incident edges and reconnects its upstream and downstream neighbours when that
does not create a cycle.

## Reactive state

`create_pipeline_controller` exposes read-only accessors and actions:

```ts
nodes();
edges();
selected_node();
stats();
link_counts();
invalid_node_ids();
invalid_edge_ids();
cycle_node_ids();
cycle_edge_ids();
node_issues(id);
add_node(type_id, center);
move_node(id, position);
update_property(id, key, value);
add_link(from_id, to_id);
remove_link(edge_id);
delete_node(id);
export_config();
```

`link_counts` maps every node id to its used input/output slots. `node_issues`
combines field validation, the schema's slot range, and cycle membership, so a
node on a loop shows an issue and gets the red border. `invalid_edge_ids` is the
set the canvas uses for dashed red links; it includes loop edges and links
incident to nodes with other issues. `cycle_node_ids` and `cycle_edge_ids`
expose the detected loop on their own.

The UI never mutates arrays or node instances directly. `create_connection_tool`
adds the Link/Unlink state machine on top of the controller and keeps pending
source selection, status messages, and mode transitions out of the graph model.

## Configuration output

`generate_config` orders reachable nodes with a topological sort and emits each
node's `type`, label, and configured fields. The field set comes from the loaded
schema, so only declared fields can appear in the output.

```yaml
name: Untitled pipeline
version: 1
entry: builtin.source
exit: builtin.sink
nodes:
    - id: http-source-9a1b2c3d
      type: http-source
      label: HTTP Source 1
      properties:
          url: 'https://api.example.com/items'
          method: GET
    - id: map-2f34a1c0
      type: map
      label: Map Fields 1
      properties:
          expression: '({ id: item.id, name: item.title })'
          drop_unmapped: true
    - id: console-sink-4e5f6a7b
      type: console-sink
      label: Console Sink 1
      properties:
          prefix: '[pipeline]'
          pretty: true
edges:
    - from: http-source-9a1b2c3d
      to: map-2f34a1c0
    - from: map-2f34a1c0
      to: console-sink-4e5f6a7b
```

JSON output uses the same shape with four-space indentation. JSON-typed
properties are parsed when valid; otherwise the original text is preserved so
the user can see and fix the error.

## Extending the object library

1. Add or edit a YAML or JSON file under `src/schema/`.
2. Give the object a unique `type`, a `name`, a `description`, and explicit
   `inputs` and `outputs` slot ranges.
3. List `required` and `optional` fields, each with a `name` and a data `type`.
4. Restart or let Vite reload; `import.meta.glob` merges every schema file.

No registry edit, palette edit, or component change is required. The role,
library group, port dots, inspector sections, defaults, and exported fields are
all derived from the schema. The same format can be uploaded at runtime through
Settings → Object schema; uploading a document replaces the library instead of
merging with the checked-in files.

To add a new field control, extend `PropertyType` and the relevant branch in
`PropertyField.tsx`. Roles are derived from slot ranges, so no role classes or
graph-rule branches need to be edited.

## Testing

The suite runs on Vitest with `happy-dom`. `vitest.config.ts` applies the Solid
2 JSX transform and the Ark UI compatibility plugin, so components are rendered
in a browser-like environment while the domain tests run against the same
reactive runtime as the app.

- `src/domain/*.test.ts` covers object types and schema validation, uploaded
  schemas and PAL presets, node immutability and serialization, graph rules and
  geometry, layout, controller state, connection modes, settings, and config
  export.
- `src/components/*.test.tsx` covers the settings dialog and schema upload,
  object library updates, pointer-driven palette dragging, and node cards.
- `src/test/factories.ts` builds types, nodes, and edges for tests; reusable
  setup lives in `src/test/setup.ts`.

Because Solid 2 batches updates per microtask, tests call `flush()` before
asserting on signal-derived state.

## Solid 2 and Ark UI compatibility

Ark UI 5.40 is compiled against Solid 1.x. Its internals rely on APIs that were
removed or reshaped in Solid 2, including one-argument `createEffect`, `on`,
`onMount`, `mergeProps`, `splitProps`, `Index`, and optional contexts that
return `undefined`.

`vite-plugin-solid2-compat.ts` redirects imports from packages under
`node_modules/@ark-ui`, `@zag-js`, and `@solid-primitives` to `src/compat/`.
Application code continues to import the real `solid-js` and `@solidjs/web`.

The compatibility layer:

- maps one-argument effects to Solid 2 `createTrackedEffect`;
- collects `onCleanup` calls made inside effects;
- emulates Solid 1 `on`, `onMount`, `mergeProps`, `splitProps`, `batch`,
  `createComputed`, and `Index`;
- restores the Solid 1 context object shape (`{ Provider, id }`) and optional
  context semantics.

The plugin must stay **before** the Solid plugin in `vite.config.ts`, and Ark
packages are excluded from dependency pre-bundling so the redirect applies.
This is a deliberate bridge for the first draft, not a permanent fork of Ark.

## Conventions

- Variables, functions, and file exports use `snake_case`.
- Classes and types use `CamelCase`; Solid components use `PascalCase`.
- Four-space indentation, single quotes, semicolons, 100-character print width.
- No writes inside memos, effect computations, or component bodies.
- Props are read through the props object; they are not destructured.

Run `pnpm format`, `pnpm typecheck`, and `pnpm lint` before committing.

## Known limitations

- Pipeline execution, validation of expression syntax, persistence, and import
  of existing configuration files are not implemented.
- The canvas can be zoomed and panned, but there is no overview/minimap.
- Links are automatically routed with a fixed cubic curve; there is no manual
  re-routing or edge dragging.
- Schema loading is eager; a large library would benefit from lazy loading.
- Field values are stored as text placeholders; there is no expression or
  cross-field validation.
- Ark UI's Solid 1 typings are wrapped by `src/components/ark-ui.ts`; vendor
  types are not modified.
