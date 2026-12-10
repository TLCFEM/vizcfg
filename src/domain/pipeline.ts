import { createMemo, createSignal } from 'solid-js';
import { object_type_registry, type ObjectTypeRegistry, type PropertyIssue } from './object-type';
import { PipelineNode, type NodePosition } from './node';
import {
    auto_connect,
    deduplicate_edges,
    edge_id,
    find_cycles,
    make_room_for_node,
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

export interface SchemaUpdate {
    /** Existing nodes that were rebound to a new definition with the same type id. */
    updated: number;
    /** Nodes removed because the loaded schema no longer declares their type. */
    removed: number;
    /** Links removed because one of their endpoints disappeared. */
    edges_removed: number;
}

/**
 * The controller can be handed a registry directly (tests and embedders) or an
 * accessor, which lets the schema dialog swap the active registry at runtime.
 */
export type RegistrySource = ObjectTypeRegistry | (() => ObjectTypeRegistry);

/**
 * Random suffix for generated node ids.
 *
 * `crypto.randomUUID` is only exposed in secure contexts. Opening the app from
 * a LAN address (or a test harness on a non-secure origin) leaves it undefined
 * in every browser, so fall back to `getRandomValues`, which works everywhere.
 */
function random_id_suffix(): string {
    if (typeof crypto !== 'undefined') {
        if (typeof crypto.randomUUID === 'function') {
            return crypto.randomUUID().slice(0, 8);
        }

        if (typeof crypto.getRandomValues === 'function') {
            const bytes = new Uint8Array(4);
            crypto.getRandomValues(bytes);
            return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
        }
    }

    return Math.random().toString(16).slice(2, 10).padEnd(8, '0');
}

export interface PipelineControllerOptions {
    /**
     * Evaluated reactively. When it returns false, feedback loops are allowed
     * and existing cycles are not highlighted.
     */
    enforce_acyclic?: () => boolean;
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
    invalid_edge_ids: () => Set<string>;
    cycle_node_ids: () => Set<string>;
    cycle_edge_ids: () => Set<string>;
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
    apply_schema: (registry?: ObjectTypeRegistry) => SchemaUpdate;
}

export function create_pipeline_controller(
    registry: RegistrySource = object_type_registry,
    options: PipelineControllerOptions = {},
): PipelineController {
    const get_registry = typeof registry === 'function' ? registry : () => registry;
    const enforce_acyclic = options.enforce_acyclic ?? (() => true);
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

    function validation_issues(id: string): PropertyIssue[] {
        const node = node_by_id(id);
        if (!node) {
            return [];
        }
        const counts = link_counts().get(id) ?? { input: 0, output: 0 };
        return node.issues_for_links(counts.input, counts.output);
    }

    const cycle_membership = createMemo(() =>
        enforce_acyclic()
            ? find_cycles(edges())
            : { nodes: new Set<string>(), edges: new Set<string>() },
    );

    const cycle_node_ids = createMemo(() => {
        const rendered = new Set(
            nodes()
                .filter((node) => !node.is_builtin)
                .map((node) => node.id),
        );
        return new Set([...cycle_membership().nodes].filter((id) => rendered.has(id)));
    });

    const cycle_edge_ids = createMemo(() => cycle_membership().edges);

    function node_issues(id: string): PropertyIssue[] {
        const issues = validation_issues(id);
        if (cycle_node_ids().has(id)) {
            issues.push({
                key: 'cycle',
                message: 'Part of a cycle — remove one of the links to make the graph acyclic.',
            });
        }
        return issues;
    }

    const issue_node_ids = createMemo(
        () =>
            new Set(
                nodes()
                    .filter((node) => !node.is_builtin && validation_issues(node.id).length > 0)
                    .map((node) => node.id),
            ),
    );

    const invalid_node_ids = createMemo(() => new Set([...issue_node_ids(), ...cycle_node_ids()]));

    const invalid_edge_ids = createMemo(() => {
        const ids = new Set(cycle_edge_ids());
        const issue_ids = issue_node_ids();

        if (issue_ids.size > 0) {
            for (const edge of edges()) {
                if (issue_ids.has(edge.from) || issue_ids.has(edge.to)) {
                    ids.add(edge.id);
                }
            }
        }

        return ids;
    });

    const stats = createMemo(() => {
        const current_nodes = nodes();
        return {
            nodes: current_nodes.filter((node) => !node.is_builtin).length,
            links: edges().length,
            invalid: invalid_node_ids().size,
        };
    });

    function next_label(type_id: string): string {
        const object_type = get_registry().require(type_id);
        const count = nodes().filter((node) => node.object_type.id === type_id).length + 1;
        return `${object_type.name} ${count}`;
    }

    function select_node(id: string | null): void {
        set_selected_id(id);
    }

    function add_node(type_id: string, center: NodePosition): PipelineNode | undefined {
        const object_type = get_registry().get(type_id);
        if (!object_type || object_type.is_builtin) {
            return undefined;
        }

        const node = new PipelineNode(
            `${object_type.id}-${random_id_suffix()}`,
            object_type,
            next_label(type_id),
            { x: 0, y: 0 },
            object_type.create_default_properties(),
        );

        const placed_node = node.with_position({
            x: Math.round(center.x - PIPELINE_NODE_WIDTH / 2),
            y: Math.round(center.y - node.card_height / 2),
        });

        const next_nodes = [...nodes(), placed_node];
        const next_edges = auto_connect(next_nodes, edges(), placed_node.id, undefined, {
            enforce_acyclic: enforce_acyclic(),
        });

        set_nodes(make_room_for_node(next_nodes, placed_node.id));
        set_edges(next_edges);
        set_selected_id(placed_node.id);
        return placed_node;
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

        set_edges((current_edges) =>
            remove_node_and_reconnect(nodes(), current_edges, id, {
                enforce_acyclic: enforce_acyclic(),
            }),
        );
        set_nodes((current_nodes) =>
            current_nodes.filter((current_node) => current_node.id !== id),
        );
        if (selected_id() === id) {
            set_selected_id(null);
        }
    }

    function add_link(from_id: string, to_id: string): ConnectionValidation {
        const rules = { enforce_acyclic: enforce_acyclic() };
        const validation = validate_connection(nodes(), edges(), from_id, to_id, rules);
        if (!validation.ok) {
            return validation;
        }

        // Re-check against the latest edge list inside the updater. Signals
        // batch reads, so two rapid calls could otherwise both validate against
        // the same snapshot and add a duplicate link or overflow a slot.
        let applied: ConnectionValidation = validation;
        set_edges((current_edges) => {
            applied = validate_connection(nodes(), current_edges, from_id, to_id, rules);
            if (!applied.ok) {
                return current_edges;
            }

            return [...current_edges, { id: edge_id(from_id, to_id), from: from_id, to: to_id }];
        });

        return applied;
    }

    function remove_link(edge_identifier: string): boolean {
        let removed = false;
        set_edges((current_edges) => {
            if (!current_edges.some((edge) => edge.id === edge_identifier)) {
                return current_edges;
            }

            removed = true;
            return current_edges.filter((edge) => edge.id !== edge_identifier);
        });

        return removed;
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

    /**
     * Reconcile the canvas with the active registry after a schema load.
     * Instances whose type id still exists are rebound to the new definition so
     * the palette, inspector, and export all use the uploaded schema. Instances
     * whose type disappeared are removed together with their links.
     */
    function apply_schema(registry_override?: ObjectTypeRegistry): SchemaUpdate {
        const active = registry_override ?? get_registry();
        const next_nodes: PipelineNode[] = [];
        let updated = 0;
        let removed = 0;

        for (const node of nodes()) {
            const object_type = active.get(node.object_type.id);
            if (!object_type) {
                removed += 1;
                continue;
            }
            if (object_type === node.object_type) {
                next_nodes.push(node);
                continue;
            }
            next_nodes.push(node.with_object_type(object_type));
            updated += 1;
        }

        const next_ids = new Set(next_nodes.map((node) => node.id));
        const current_edges = edges();
        const next_edges = current_edges.filter(
            (edge) => next_ids.has(edge.from) && next_ids.has(edge.to),
        );

        set_nodes(next_nodes);
        set_edges(next_edges);
        if (selected_id() && !next_ids.has(selected_id()!)) {
            set_selected_id(null);
        }

        return {
            updated,
            removed,
            edges_removed: current_edges.length - next_edges.length,
        };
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
        invalid_edge_ids,
        cycle_node_ids,
        cycle_edge_ids,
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
        apply_schema,
    };
}
