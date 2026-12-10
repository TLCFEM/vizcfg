import { stringify as stringify_yaml } from 'yaml';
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
