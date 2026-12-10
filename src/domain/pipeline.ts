import { createMemo, createSignal } from 'solid-js';
import { object_type_registry, type ObjectTypeRegistry, type PropertyIssue } from './object-type';
import { PipelineNode, type NodePosition } from './node';
import {
    auto_connect,
    deduplicate_edges,
    edge_id,
    make_room_for_node,
    PIPELINE_NODE_HEIGHT,
    PIPELINE_NODE_WIDTH,
    remove_node_and_reconnect,
    validate_connection,
    type ConnectionValidation,
    type Edge,
} from './graph';
import { generate_config, type PipelineConfig } from './config';
import { tidy_layout } from './layout';

export interface LinkCount {
    input: number;
    output: number;
}

export interface PipelineController {
    nodes: () => PipelineNode[];
    edges: () => Edge[];
    selected_id: () => string | null;
    selected_node: () => PipelineNode | undefined;
    pipeline_name: () => string;
    stats: () => { nodes: number; links: number; invalid: number };
    link_counts: () => Map<string, LinkCount>;
    invalid_node_ids: () => Set<string>;
    node_issues: (id: string) => PropertyIssue[];
    node_by_id: (id: string) => PipelineNode | undefined;
    select_node: (id: string | null) => void;
    set_pipeline_name: (name: string) => void;
    add_node: (type_id: string, center: NodePosition) => PipelineNode | undefined;
    move_node: (id: string, position: NodePosition) => void;
    update_property: (id: string, key: string, value: unknown) => void;
    rename_node: (id: string, label: string) => void;
    delete_node: (id: string) => void;
    add_link: (from_id: string, to_id: string) => ConnectionValidation;
    remove_link: (edge_identifier: string) => boolean;
    tidy_up: () => void;
    reset: () => void;
    export_config: () => PipelineConfig;
}

export function create_pipeline_controller(
    registry: ObjectTypeRegistry = object_type_registry,
): PipelineController {
    const [nodes, set_nodes] = createSignal<PipelineNode[]>([]);
    const [edges, set_edges] = createSignal<Edge[]>([]);
    const [selected_id, set_selected_id] = createSignal<string | null>(null);
    const [pipeline_name, set_pipeline_name] = createSignal('Untitled pipeline');

    const node_by_id = (id: string) => nodes().find((node) => node.id === id);
    const selected_node = createMemo(() => {
        const id = selected_id();
        return id ? node_by_id(id) : undefined;
    });

    const link_counts = createMemo(() => {
        const counts = new Map<string, LinkCount>();
        for (const node of nodes()) {
            counts.set(node.id, { input: 0, output: 0 });
        }
        for (const edge of edges()) {
            const from = counts.get(edge.from);
            if (from) {
                from.output += 1;
            }
            const to = counts.get(edge.to);
            if (to) {
                to.input += 1;
            }
        }
        return counts;
    });

    function node_issues(id: string): PropertyIssue[] {
        const node = node_by_id(id);
        if (!node) {
            return [];
        }
        const counts = link_counts().get(id) ?? { input: 0, output: 0 };
        return node.issues_for_links(counts.input, counts.output);
    }

    const invalid_node_ids = createMemo(
        () =>
            new Set(
                nodes()
                    .filter((node) => !node.is_builtin && node_issues(node.id).length > 0)
                    .map((node) => node.id),
            ),
    );

    const stats = createMemo(() => {
        const current_nodes = nodes();
        return {
            nodes: current_nodes.filter((node) => !node.is_builtin).length,
            links: edges().length,
            invalid: invalid_node_ids().size,
        };
    });

    function next_label(type_id: string): string {
        const object_type = registry.require(type_id);
        const count = nodes().filter((node) => node.object_type.id === type_id).length + 1;
        return `${object_type.name} ${count}`;
    }

    function select_node(id: string | null): void {
        set_selected_id(id);
    }

    function add_node(type_id: string, center: NodePosition): PipelineNode | undefined {
        const object_type = registry.get(type_id);
        if (!object_type || object_type.is_builtin) {
            return undefined;
        }

        const position = {
            x: Math.round(center.x - PIPELINE_NODE_WIDTH / 2),
            y: Math.round(center.y - PIPELINE_NODE_HEIGHT / 2),
        };

        const node = new PipelineNode(
            `${object_type.id}-${crypto.randomUUID().slice(0, 8)}`,
            object_type,
            next_label(type_id),
            position,
            object_type.create_default_properties(),
        );

        const next_nodes = [...nodes(), node];
        const next_edges = auto_connect(next_nodes, edges(), node.id);

        set_nodes(make_room_for_node(next_nodes, node.id));
        set_edges(next_edges);
        set_selected_id(node.id);
        return node;
    }

    function move_node(id: string, position: NodePosition): void {
        set_nodes((current_nodes) =>
            current_nodes.map((node) => {
                if (node.id !== id || node.is_builtin) {
                    return node;
                }
                return node.with_position(position);
            }),
        );
    }

    function update_property(id: string, key: string, value: unknown): void {
        set_nodes((current_nodes) =>
            current_nodes.map((node) => (node.id === id ? node.with_property(key, value) : node)),
        );
    }

    function rename_node(id: string, label: string): void {
        set_nodes((current_nodes) =>
            current_nodes.map((node) => (node.id === id ? node.with_label(label) : node)),
        );
    }

    function delete_node(id: string): void {
        const node = node_by_id(id);
        if (!node || node.is_builtin) {
            return;
        }

        set_edges((current_edges) => remove_node_and_reconnect(current_edges, id));
        set_nodes((current_nodes) =>
            current_nodes.filter((current_node) => current_node.id !== id),
        );
        if (selected_id() === id) {
            set_selected_id(null);
        }
    }

    function add_link(from_id: string, to_id: string): ConnectionValidation {
        const validation = validate_connection(nodes(), edges(), from_id, to_id);
        if (!validation.ok) {
            return validation;
        }

        set_edges((current_edges) => [
            ...current_edges,
            { id: edge_id(from_id, to_id), from: from_id, to: to_id },
        ]);
        return validation;
    }

    function remove_link(edge_identifier: string): boolean {
        const current_edges = edges();
        if (!current_edges.some((edge) => edge.id === edge_identifier)) {
            return false;
        }

        set_edges(current_edges.filter((edge) => edge.id !== edge_identifier));
        return true;
    }

    function tidy_up(): void {
        set_nodes((current_nodes) => tidy_layout(current_nodes, edges()));
    }

    function reset(): void {
        set_nodes([]);
        set_edges([]);
        set_selected_id(null);
        set_pipeline_name('Untitled pipeline');
    }

    function export_config(): PipelineConfig {
        return generate_config(pipeline_name(), nodes(), deduplicate_edges(edges()));
    }

    return {
        nodes,
        edges,
        selected_id,
        selected_node,
        pipeline_name,
        stats,
        link_counts,
        invalid_node_ids,
        node_issues,
        node_by_id,
        select_node,
        set_pipeline_name,
        add_node,
        move_node,
        update_property,
        rename_node,
        delete_node,
        add_link,
        remove_link,
        tidy_up,
        reset,
        export_config,
    };
}
