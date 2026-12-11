# Pipeline Config Studio

A browser-based visual editor for directed pipeline configuration files. Drag
object types from the library onto an unbounded canvas, link them, edit their
properties, and export the result as YAML.

Built with **Solid 2**, **Ark UI**, and **pnpm**. A small compatibility layer
lets Ark UI 5 (compiled against Solid 1) run on Solid 2 without affecting
application code.

## Quick start

```bash
pnpm install
pnpm dev
```

Vite listens on port `3000` and on all interfaces (`host: true`).

| Script               | Purpose                                  |
| -------------------- | ---------------------------------------- |
| `pnpm dev`           | Start the development server             |
| `pnpm build`         | Build the static site into `dist/client` |
| `pnpm preview`       | Preview the production build             |
| `pnpm typecheck`     | Run `tsc --noEmit`                       |
| `pnpm lint`          | Run Oxlint with the Solid 2 rule set     |
| `pnpm lint:fix`      | Apply Oxlint fixes                       |
| `pnpm format`        | Format the repository with Prettier      |
| `pnpm format:check`  | Verify formatting without writing        |
| `pnpm check`         | Run formatting, lint, types, and tests   |
| `pnpm test`          | Run the Vitest suite once                |
| `pnpm test:watch`    | Run Vitest in watch mode                 |
| `pnpm test:coverage` | Collect V8 coverage                      |

## Using the editor

- **Canvas** — scroll to zoom, drag the background to pan. Objects come from
  the palette; the canvas starts empty and has no fixed bounds.
- **Object library** — a collapsible tree grouped by derived role: Sources,
  Transforms, and Sinks. Rows show slot capacity (`1→1`, `3→1`, and so on);
  multi-slot types are highlighted. Selecting an object previews link
  compatibility in the library: green rows can feed it, blue rows can be fed
  by it, two-tone rows work in both directions, and unavailable rows are
  dimmed. Dragging uses pointer events rather than native HTML5 drag-and-drop,
  and the floating panels fade out while you drag. A bottom-left cancel zone
  appears during the drag; drop there to discard the pending object.
- **Workspace panel** — top-right and collapsible. Groups the pipeline actions
  (Export config, Tidy up, Reset) with the object-schema controls: load the PAL
  example, upload a custom YAML/JSON file from the device, or restore the
  bundled default. The export dialog offers the native **Graph** document and
  a **Nested** document that follows the schema's export mapping.
- **Settings** — topbar button for theme, snapping, horizontal/vertical
  routing, animated data flow, and acyclic enforcement.
- **Inspector** — opens directly below the workspace panel and edits the
  selected object's name and schema-defined fields. Object cards show every
  configured field in a compact grid; the issue badge has a dedicated row that
  is reserved even when the object is valid, so validation never changes the
  card height. Hover the badge to read the validation messages.
- **Connection toolbar** — three modes:
    - **Arrange** — drag or select objects, select links, and delete links.
    - **Link** — click an output, then a compatible input.
    - **Unlink** — click a highlighted link to remove it.

`Esc` returns to Arrange mode. Rejected links and incomplete objects are
reported inline.

## Schema model

Object definitions live in YAML or JSON files under `src/schema/`; the default
schema is loaded eagerly with `import.meta.glob`. A file declares an `objects`
array:

```yaml
objects:
    - type: map
      name: Map Fields
      description: Reshape records with a mapping expression.
      inputs: { min: 1, max: 1 }
      outputs: { min: 1, max: 1 }
      precondition: ['*', '~file-source']
      postcondition: ['*']
      required:
          - name: expression
            label: Mapping expression
            type: text
      optional:
          - name: drop_unmapped
            type: boolean
            default: true
```

Roles are derived from slot ranges: `inputs.max: 0` is a source,
`outputs.max: 0` is a sink, and anything else is a transform. `min` is the
required link count and `max` is the capacity. Property types are `string`,
`text`, `password`, `number`, `boolean`, `select`, and `json`.

`precondition` and `postcondition` list the object types a node accepts from
upstream and emits to downstream. `*` accepts every type, a `~` prefix excludes
a type, and bare names are explicit allow-list entries. A list containing only
exclusions means "everything except these types"; omitting the field accepts
everything. For example, `['*', '~fft']` accepts every neighbour except the
FFT object type.

The optional `export` block describes where a type appears in the nested YAML
mode. `path` is the section tree, `properties` remaps or omits serialized
fields, and a mapping may scale numeric values. Types without a path fall back
to a top-level section named after their type, while `omit: true` excludes the
type from nested output:

```yaml
export:
    path: search_orchestrator.tdr.peak_finder
    properties:
        implementation: implementation.type
        threshold_strategy: threshold.strategy
        threshold_value: threshold.value
        debug_only: null
        ram_budget_mb:
            path: limits.bytes
            multiply: 1048576
```

Schemas can also be uploaded at runtime from the workspace panel. An upload is
parsed and fully validated before it replaces the active library; nodes whose
type id still exists are rebound, nodes with unknown types are removed with
their links, and malformed documents leave the current library untouched. The
bundled `src/examples/pal-schema.yaml` can be loaded from the same control.

### Schema metaschema

Because the schema format is itself just a document with object types, it can
be described in its own format. The bundled
`src/examples/metaschema.yaml` does exactly that: load it from the workspace
panel's Object schema control → "Metaschema" and the palette exposes the
constructs a schema can contain:

- **Schema Document** — the envelope (`version`, `name`) that contains object
  types.
- **Object Type** — one entry in `objects`, with its type id, display name,
  description, icon, color, and built-in flag.
- **Slot Range** — an `inputs` or `outputs` capacity (`min`, `max`).
- **Property Definition** — a `required` or `optional` field, including its
  field type, default, options, and numeric bounds.
- **Connection Rule** — a `precondition` or `postcondition` list with
  wildcards and exclusions.
- **Export Mapping** — the optional nested-export `path`, `omit` flag, and
  property mapping.

This is the metaclass/class/instance layering: the metaschema describes what a
schema document may contain, a schema such as the PAL schema declares the
object types, and a pipeline configuration instantiates those types. The
metaschema itself round-trips through the same parser and registry as any other
schema, so it is not a separate validation path.

`builtin.source` and `builtin.sink` are defined in code, excluded from the
palette, and reserved as the exported entry and exit identifiers.

## Graph rules

- Links leave the right edge and enter the left edge. Each link gets its own
  slot; there are cubic and orthogonal routing modes.
- Automatic linking on drop connects the nearest compatible upstream and
  downstream objects within the snap radius. A transform dropped on a link
  branches from the upstream object when that object still has an output slot,
  keeping the existing link intact; otherwise the link is split. Empty input
  slots are filled before replacing anything; when every reachable downstream
  target is full, the incoming link nearest the drop makes room for the new
  object only when the drop lands within snapping distance of that link. A far
  drop never removes an existing link. Every object type follows the same
  snap-radius reach, so a far drop stays isolated instead of stealing or
  stretching a link.
- **Tidy up** reflows each connected group into dependency columns, then moves
  cards onto shared port centerlines. Connected cards in adjacent columns line
  up exactly where the graph permits, so horizontal links stay horizontal and
  same-column links stay vertical instead of taking needless orthogonal steps.
- Manual links reject missing objects, missing ports, full slots, duplicate
  links, self-links, indirect duplicates, object-type conditions, and (when
  enabled) cycles. Automatic linking applies the same conditions, so it only
  connects compatible neighbours.
- With acyclic enforcement off, loops are allowed and highlighted. Turning it
  back on keeps existing loops but marks their links and objects invalid.
- Deleting an object removes its links and reconnects either side when that
  does not create a cycle.
- Dropped objects make room in their row; Snap to grid rounds card corners to
  the visible grid step.

Nodes are immutable and live in a Solid signal inside
`create_pipeline_controller`. The controller exposes nodes, edges, selection,
counts, issues, graph actions, layout, reset, schema reconciliation, and config
export. `create_connection_tool` adds the Link/Unlink state machine on top.

## Project layout

```text
src/
├── App.tsx / App.css        shell, layout, and styles
├── Document.tsx             document metadata shell
├── compat/                  Solid 1 bridge for Ark UI and Zag
├── components/
│   ├── Canvas.tsx           zoom/pan, SVG links, node rendering
│   ├── Palette.tsx          Ark UI object tree and pointer drag source
│   ├── NodeCard.tsx         draggable object card with ports
│   ├── Inspector.tsx        property editor for the selection
│   ├── PropertyField.tsx    dynamic field controls
│   ├── CanvasMenu.tsx       collapsible top-right workspace panel
│   ├── ConfigImport.tsx     configuration upload control
│   ├── SchemaSettings.tsx   object-schema upload and restore controls
│   ├── SettingsDialog.tsx   workspace and theme settings
│   ├── ExportDialog.tsx     YAML export dialog
│   ├── ConnectionToolbar.tsx
│   ├── ark-ui.ts            typed Ark UI facade
│   ├── read-file.ts         shared text-file reader
│   └── drag-drop.ts         palette drag controller and payloads
├── domain/
│   ├── object-type.ts       schema types, validation, registry, built-ins
│   ├── node.ts              immutable configured node instances
│   ├── graph.ts             ports, links, cycles, auto-connect, routing
│   ├── layout.ts            Tidy up column reflow and centerline alignment
│   ├── pipeline.ts          reactive graph controller
│   ├── connection-tool.ts   link/unlink state machine
│   ├── schema.ts            active schema controller
│   ├── settings.ts          grid, routing, acyclic, and theme preferences
│   ├── theme.ts             system/light/dark document theming
│   ├── config.ts            configuration parsing and serialization
│   └── format.ts            shared count/noun formatting
├── examples/pal-schema.yaml
├── examples/metaschema.yaml
└── schema/default-schema.yaml

tests/
├── App.test.tsx             app-level integration suite
├── components/              UI behaviour suites
├── compat/                  Solid 1 bridge coverage
├── domain/                  schema, graph, controller, and serialization suites
└── support/                 Vitest setup, DOM helpers, and factories
```

The domain layer has no UI dependencies. Components read controller signals
and call controller actions; all graph state lives in the controller.

## Configuration output

`generate_config` orders nodes topologically and emits each node's `type`,
label, and declared properties, followed by the edges:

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
          url: https://api.example.com/items
edges:
    - from: http-source-9a1b2c3d
      to: map-2f34a1c0
```

JSON values inside `json` fields are parsed when valid; malformed text is kept
so it remains visible and fixable. `config_to_json` provides the same shape as
JSON for programmatic use.

The export dialog has two modes:

- **Graph** emits the flat `nodes`/`edges` document shown above. It is the
  studio's native format and is what **Import config** reads back.
- **Nested** walks the object types' optional `export` mappings and builds a
  section tree such as `search_orchestrator.dedispersion.input_stream` or
  `search_orchestrator.tdr.fft`. The bundled PAL schema uses this mapping to
  write documents compatible with existing nested PAL configuration files. A
  type without an explicit path becomes a top-level section named after the
  type, and duplicate exact paths are emitted as a list.

The **Import config** button accepts the same YAML or JSON shape and rebuilds
the canvas from it. Nodes are recreated from the active object schema, links
are restored, and the graph is reflowed into a clean left-to-right layout. An
upload with unknown object types is rejected as a whole, leaving the current
canvas untouched.

## Testing

Vitest runs with `happy-dom`. `vitest.config.ts` applies the Solid 2 JSX
transform and the Ark compatibility plugin, so domain tests use the same
reactive runtime as the UI.

- `tests/domain/*.test.ts` covers schemas, nodes, graph rules, layout, controller
  state, connection modes, settings, theming, and serialization.
- `tests/components/*.test.tsx` covers the settings dialog and schema upload,
  palette dragging, and node cards.
- `tests/compat/solid.test.ts` covers the Solid 1 `mergeProps`/`splitProps`
  behaviour used by Ark UI.
- `tests/support/factories.ts` builds types, nodes, and edges;
  `tests/support/setup.ts` provides shared test setup.

Solid 2 batches updates per microtask, so tests call `flush()` before asserting
on signal-derived state.

## Compatibility and conventions

Ark UI 5 relies on Solid 1 APIs that Solid 2 removed or reshaped.
`vite-plugin-solid2-compat.ts` redirects only imports originating inside
`@ark-ui`, `@zag-js`, and `@solid-primitives` to `src/compat/`. The plugin must
stay before the Solid plugin, and those packages are excluded from dependency
pre-optimization.

- Variables, functions, and exports use `snake_case`; classes and types use
  `PascalCase`; components use `PascalCase`.
- Four-space indentation, single quotes, semicolons, 100-character print width.
- Props are read through the props object, not destructured.
- No writes inside memos, effect computations, or component bodies.

Run `pnpm format`, `pnpm typecheck`, `pnpm lint`, and `pnpm test` before
committing.

## Limitations

Pipeline execution, expression validation, and persistence are not
implemented. There is no minimap or manual link routing, and the schema loader
is eager. Field values are stored as text placeholders without cross-field
validation.
