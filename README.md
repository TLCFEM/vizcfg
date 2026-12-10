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

| Script              | Purpose                                  |
| ------------------- | ---------------------------------------- |
| `pnpm dev`          | Start the Vite development server        |
| `pnpm build`        | Build the static site into `dist/client` |
| `pnpm preview`      | Preview the production build             |
| `pnpm typecheck`    | Run `tsc --noEmit`                       |
| `pnpm lint`         | Run Oxlint with the Solid 2 rule set     |
| `pnpm format`       | Format the repository with Prettier      |
| `pnpm format:check` | Verify formatting without writing files  |

## UI layout

- **Canvas** — the full workspace. It starts empty; objects are dragged here
  from the library. The canvas is unbounded, so objects can be placed anywhere
  and reached again by panning. Scroll to zoom and drag the background to pan.
- **Object library** — a floating, collapsible Ark UI tree grouped by category.
  Every non-built-in object type in `src/object-types/` appears automatically.
- **Inspector** — a floating panel for the selected object. It renders required
  and optional property fields from the object type definition.
- **Connection toolbar** — a floating bottom toolbar with three modes:
    - **Arrange** — drag objects and select them for editing. Click a link to
      select it; a small × button appears on the link to delete it. Clicking the
      canvas clears the selection.
    - **Link** — click an object with an output port, then a compatible object
      with an input port.
    - **Unlink** — click a highlighted link in the canvas to remove it.
- **Tidy up** — reflows each connected group using its links, with columns by
  graph depth and crossing-minimizing order within each column.
- **Export YAML** — opens a dialog with the generated configuration. The same
  data can be copied to the clipboard or downloaded as `pipeline.yaml`.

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
│   ├── ark-ui.ts               typed façade around Ark UI components
│   └── drag-drop.ts            palette-to-canvas drag payload
├── domain/
│   ├── config.ts               graph -> configuration serialization
│   ├── connection-tool.ts      link-editing state machine
│   ├── graph.ts                ports, edges, auto-linking, cycle checks
│   ├── layout.ts               column reflow for the Tidy up action
│   ├── node.ts                 immutable configured node instances
│   ├── object-type.ts          object model, registry, YAML loader
│   └── pipeline.ts             reactive pipeline controller
└── object-types/               data-driven object definitions
    ├── sources/
    ├── transforms/
    └── sinks/
```

The domain layer has no UI dependencies. Components read signals from the
pipeline controller and call its actions; the controller owns all graph state.

## Object model

Every available object is described by a YAML or JSON file. Files are loaded
eagerly with `import.meta.glob`, so adding a file is enough to add an object
type to the library.

```yaml
id: map
name: Map Fields
role: transform
category: Transforms
icon: ⇄
color: '#f97316'
description: Reshape records with a mapping expression.
properties:
    - key: expression
      label: Mapping expression
      type: text
      required: true
      default: '({ id: item.id, name: item.title })'
      description: Expression that returns the output record.
    - key: drop_unmapped
      label: Drop unmapped fields
      type: boolean
      required: false
      default: true
```

### Roles

The role determines which ports an object exposes and which class is created:

| Role        | Class                 | Input | Output | Purpose              |
| ----------- | --------------------- | ----- | ------ | -------------------- |
| `source`    | `SourceObjectType`    | no    | yes    | Pipeline entry point |
| `transform` | `TransformObjectType` | yes   | yes    | Processing step      |
| `sink`      | `SinkObjectType`      | yes   | no     | Pipeline exit point  |

A source therefore only has outgoing links, a sink only incoming links, and an
intermediate object can have both. Links always leave the right edge of an
object and arrive on the left edge. Each link gets its own dot in a column along
that edge, so one object can fan out to several downstream objects or receive
from several upstream ones. A link is stroked with a gradient that runs from the
source object's colour at its output slot to the target object's colour at its
input slot.

`ObjectType` is the shared base class. It validates the schema, exposes
required and optional properties, creates defaults, coerces values, and
validates configured values. `ObjectTypeRegistry` owns the loaded types and
provides category grouping for the library.

### Property types

The inspector supports `string`, `text`, `password`, `number`, `boolean`,
`select`, and `json`. Each definition can also provide `placeholder`,
`description`, `default`, and number `min`/`max`/`step` values.

Validation is intentionally lightweight: required values, numeric ranges,
valid JSON, and select membership. Invalid values do not remove an object from
the canvas; they are surfaced on the card and in the inspector so the user can
finish the configuration. Invalid objects get a red border and warning glow,
and links attached to an invalid object are drawn as dashed red curves.

### Inheritance

Object type files may include `extends: <type-id>`. Properties are merged by
key (the child wins), and circular inheritance is rejected. This keeps shared
fields such as authentication options in one definition.

### Reserved endpoint identifiers

`builtin.source` and `builtin.sink` are defined in code rather than YAML and are
excluded from the object library. They are reserved as the `entry` and `exit`
identifiers in exported configuration, but they are not placed on the canvas:
the editor starts with an empty graph.

## Nodes and graph rules

`PipelineNode` is immutable. Moving, renaming, or editing a property returns a
new node instance, which is stored in a Solid signal by
`create_pipeline_controller`.

An edge is a simple `{ id, from, to }` record. The graph stays acyclic by
checking reachability before inserting a link.

### Automatic links

Dropping a new object calls `auto_connect`:

1. If the new object accepts input, find the nearest upstream object whose
   output port is within the snap radius of its input port.
2. If the new object accepts output, find the nearest downstream object whose
   input port is within the snap radius of its output port.
3. Remove a direct upstream-to-downstream edge when the new object replaces it.
4. Reject edges that would create a cycle.

Only the ports the role actually exposes are used: a dropped source never gets
an incoming link, and a dropped sink never gets an outgoing one. Objects with no
eligible neighbour stay unlinked, so the first dropped object simply sits on the
empty canvas. Additional incoming or outgoing links are added in Link mode.

### Insertion layout

When a new object is dropped too close to objects in the same row, the canvas
makes room for it instead of letting the cards overlap. Neighbouring objects are
pushed left or right until the minimum gap is restored, and those pushes cascade
through the rest of the row. The new object keeps its drop position, so it is
squeezed into the gap between existing objects.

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

The Link mode uses the same port rules as auto-linking. A manual link is
rejected when:

- either object is missing;
- the source has no output port or the target has no input port;
- the objects are the same;
- the link already exists;
- the objects are already connected indirectly;
- the link would create a cycle.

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
add_node(type_id, center);
move_node(id, position);
update_property(id, key, value);
add_link(from_id, to_id);
remove_link(edge_id);
delete_node(id);
export_config();
```

The UI never mutates arrays or node instances directly. `create_connection_tool`
adds the Link/Unlink state machine on top of the controller and keeps pending
source selection, status messages, and mode transitions out of the graph model.

## Configuration output

`generate_config` orders reachable nodes with a topological sort and emits:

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

1. Add a YAML or JSON file under `src/object-types/`.
2. Give it a unique `id`, a `role`, a `category`, and at least one property.
3. Optionally set `extends` to inherit from another type.
4. Restart or let Vite reload; the file is picked up by `import.meta.glob`.

No registry edit, palette edit, or component change is required.

To add a new property control, extend `PropertyDefinition` and the relevant
branch in `PropertyField.tsx`. To add a new object role, add a class in
`object-type.ts`, update `create_object_type`, and add a role rule to the graph
validation if its ports differ.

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

- Pipeline execution, validation of expression syntax, persistence, upload,
  and import of existing configuration files are not implemented.
- The canvas can be zoomed and panned, but there is no overview/minimap.
- Links are automatically routed with a fixed cubic curve; there is no manual
  re-routing or edge dragging.
- Object type loading is eager; a large library would benefit from lazy loading.
- Ark UI's Solid 1 typings are wrapped by `src/components/ark-ui.ts`; vendor
  types are not modified.
