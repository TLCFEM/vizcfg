import { parse as parse_yaml, stringify as stringify_yaml } from 'yaml';
import { topological_order, type Edge } from './graph';
import type { PipelineNode } from './node';

export interface PipelineConfig {
    name: string;
    version: 1;
    entry: string;
    exit: string;
    nodes: Array<{
        id: string;
        type: string;
        label: string;
        properties: Record<string, unknown>;
    }>;
    edges: Array<{ from: string; to: string }>;
}

/** A nested document tree, ready for YAML serialization. */
export type NestedPipelineConfig = Record<string, unknown>;

export type ExportFormat = 'graph' | 'nested';

export interface ExportFormatOption {
    id: ExportFormat;
    label: string;
    description: string;
    filename: string;
}

/**
 * The two YAML shapes the studio can write. "Graph" is the native flat
 * document; "Nested" builds sections from the schema's optional export
 * mapping, which is how existing nested configuration files are laid out.
 */
export const EXPORT_FORMATS: readonly ExportFormatOption[] = [
    {
        id: 'graph',
        label: 'Graph',
        description: 'Flat nodes and edges in the studio native format.',
        filename: 'pipeline.yaml',
    },
    {
        id: 'nested',
        label: 'Nested',
        description: 'Nested sections for existing configuration layouts.',
        filename: 'pipeline-nested.yaml',
    },
];

export function generate_config(
    name: string,
    nodes: PipelineNode[],
    edges: Edge[],
): PipelineConfig {
    const ordered_nodes = topological_order(nodes, edges);

    return {
        name,
        version: 1,
        entry: 'builtin.source',
        exit: 'builtin.sink',
        nodes: ordered_nodes.map((node) => node.to_serialized()),
        edges: edges.map((edge) => ({ from: edge.from, to: edge.to })),
    };
}

export function config_to_yaml(config: PipelineConfig): string {
    return stringify_yaml(config, { indent: 4, lineWidth: 0 });
}

export function config_to_json(config: PipelineConfig): string {
    return JSON.stringify(config, null, 4);
}

/**
 * Read and write only own properties. Schema paths come from uploaded
 * documents, so a segment such as `__proto__` must create a normal key instead
 * of walking into (or replacing) the object prototype.
 */
function own_value(target: Record<string, unknown>, key: string): unknown {
    return Object.prototype.hasOwnProperty.call(target, key) ? target[key] : undefined;
}

function set_own(target: Record<string, unknown>, key: string, value: unknown): void {
    Object.defineProperty(target, key, {
        value,
        enumerable: true,
        configurable: true,
        writable: true,
    });
}

/** Write a value into a nested record, creating intermediate objects. */
function set_path(target: Record<string, unknown>, path: readonly string[], value: unknown): void {
    if (path.length === 0) {
        return;
    }

    let current = target;

    for (let index = 0; index < path.length - 1; index += 1) {
        const key = path[index];
        const next = own_value(current, key);

        if (is_record(next)) {
            current = next;
            continue;
        }

        const created: Record<string, unknown> = {};
        set_own(current, key, created);
        current = created;
    }

    set_own(current, path[path.length - 1], value);
}

function merge_records(target: Record<string, unknown>, source: Record<string, unknown>): void {
    for (const [key, value] of Object.entries(source)) {
        const current = own_value(target, key);

        if (is_record(current) && is_record(value)) {
            merge_records(current, value);
        } else {
            set_own(target, key, value);
        }
    }
}

/**
 * Insert one object's properties at its section path. A path first created as
 * a parent container merges with its owner; a second object at the same exact
 * path becomes a list so no configured object is lost.
 */
function insert_section(
    document: NestedPipelineConfig,
    path: readonly string[],
    properties: Record<string, unknown>,
    written_paths: Set<string>,
): void {
    let current = document;

    for (let index = 0; index < path.length - 1; index += 1) {
        const key = path[index];
        const next = own_value(current, key);

        if (is_record(next)) {
            current = next;
            continue;
        }

        if (Array.isArray(next)) {
            // The path already holds several objects. Give the child its own
            // entry instead of replacing the list.
            const created: Record<string, unknown> = {};
            next.push(created);
            current = created;
            continue;
        }

        const created: Record<string, unknown> = {};
        set_own(current, key, created);
        current = created;
    }

    const key = path[path.length - 1];
    const path_id = path.join('\u0000');
    const existing = own_value(current, key);

    if (existing === undefined) {
        set_own(current, key, properties);
        written_paths.add(path_id);
    } else if (!written_paths.has(path_id) && is_record(existing)) {
        // The section was created while inserting a child, so this is the
        // first object that actually owns it.
        merge_records(existing, properties);
        written_paths.add(path_id);
    } else if (Array.isArray(existing)) {
        existing.push(properties);
    } else {
        set_own(current, key, [existing, properties]);
    }
}

function export_properties(node: PipelineNode): Record<string, unknown> {
    const output: Record<string, unknown> = {};
    const mappings = node.object_type.export_properties;

    for (const [name, value] of Object.entries(node.serialized_properties())) {
        const mapping = mappings.get(name);

        if (mapping) {
            if (mapping.path === null) {
                continue;
            }
            const mapped =
                typeof value === 'number' && mapping.multiply !== 1
                    ? value * mapping.multiply
                    : value;
            set_path(output, mapping.path, mapped);
            continue;
        }

        set_path(output, [name], value);
    }

    return output;
}

/**
 * Build a nested configuration tree. Object types may declare a section path
 * and per-property destinations in their schema; unconfigured types fall back
 * to a section named after the type. Built-in entry/exit objects and types
 * marked `export.omit` are skipped.
 */
export function generate_nested_config(
    nodes: PipelineNode[],
    edges: Edge[] = [],
): NestedPipelineConfig {
    const document: NestedPipelineConfig = {};
    const written_paths = new Set<string>();

    for (const node of topological_order(nodes, edges)) {
        if (node.is_builtin || node.object_type.export_omit) {
            continue;
        }

        const path = node.object_type.export_path ?? [node.object_type.id];
        insert_section(document, path, export_properties(node), written_paths);
    }

    return document;
}

export function nested_config_to_yaml(config: NestedPipelineConfig): string {
    return stringify_yaml(config, { indent: 4, lineWidth: 0 });
}

function is_record(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function required_string(value: unknown, field: string, label: string): string {
    if (typeof value !== 'string' || value.trim() === '') {
        throw new Error(`Pipeline ${label} needs a non-empty "${field}".`);
    }

    return value.trim();
}

/**
 * Parse an exported pipeline configuration. The document is checked as a
 * whole before the caller replaces the canvas, so a malformed upload never
 * clears or partially rewrites the current graph.
 */
export function parse_pipeline_config(source: string, label = 'configuration'): PipelineConfig {
    let parsed: unknown;

    try {
        parsed = parse_yaml(source);
    } catch (error) {
        throw new Error(`Could not parse pipeline ${label}: ${String(error)}`);
    }

    if (!is_record(parsed)) {
        throw new Error(`Pipeline ${label} must be a mapping.`);
    }

    const version = parsed.version ?? 1;
    if (version !== 1) {
        throw new Error(`Pipeline ${label} must use version 1.`);
    }

    if (!Array.isArray(parsed.nodes)) {
        throw new Error(`Pipeline ${label} must define a "nodes" array.`);
    }
    if (!Array.isArray(parsed.edges)) {
        throw new Error(`Pipeline ${label} must define an "edges" array.`);
    }

    const ids = new Set<string>();
    const nodes: PipelineConfig['nodes'] = parsed.nodes.map((raw, index) => {
        if (!is_record(raw)) {
            throw new Error(`Node ${index + 1} in ${label} must be an object.`);
        }

        const id = required_string(raw.id, 'id', label);
        const type = required_string(raw.type, 'type', label);

        if (ids.has(id)) {
            throw new Error(`Duplicate node id "${id}" in ${label}.`);
        }
        ids.add(id);

        if (raw.properties !== undefined && !is_record(raw.properties)) {
            throw new Error(`Properties of node "${id}" in ${label} must be an object.`);
        }

        return {
            id,
            type,
            label: typeof raw.label === 'string' && raw.label.trim() !== '' ? raw.label.trim() : id,
            properties: { ...(raw.properties as Record<string, unknown> | undefined) },
        };
    });

    const edge_ids = new Set<string>();
    const edges: PipelineConfig['edges'] = parsed.edges.map((raw, index) => {
        if (!is_record(raw)) {
            throw new Error(`Edge ${index + 1} in ${label} must be an object.`);
        }

        const from = required_string(raw.from, 'from', label);
        const to = required_string(raw.to, 'to', label);

        if (!ids.has(from) || !ids.has(to)) {
            throw new Error(`Edge ${from} -> ${to} in ${label} references a missing node.`);
        }
        if (from === to) {
            throw new Error(`Edge ${from} -> ${to} in ${label} links a node to itself.`);
        }

        const id = `${from}->${to}`;
        if (edge_ids.has(id)) {
            throw new Error(`Duplicate edge ${from} -> ${to} in ${label}.`);
        }
        edge_ids.add(id);

        return { from, to };
    });

    return {
        name:
            typeof parsed.name === 'string' && parsed.name.trim() !== ''
                ? parsed.name.trim()
                : 'Imported pipeline',
        version: 1,
        entry:
            typeof parsed.entry === 'string' && parsed.entry.trim() !== ''
                ? parsed.entry.trim()
                : 'builtin.source',
        exit:
            typeof parsed.exit === 'string' && parsed.exit.trim() !== ''
                ? parsed.exit.trim()
                : 'builtin.sink',
        nodes,
        edges,
    };
}
