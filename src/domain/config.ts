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
            label: typeof raw.label === 'string' && raw.label.trim() !== '' ? raw.label : id,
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
