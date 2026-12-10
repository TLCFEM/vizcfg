import { createMemo, createSignal } from 'solid-js';
import { object_type_registry, type ObjectTypeRegistry, type PropertyIssue } from './object-type';
import { PipelineNode, type NodePosition } from './node';
import {
    auto_connect,
    can_link_types,
    deduplicate_edges,
    edge_id,
    find_cycles,
    make_room_for_node,
    NODE_GAP,
    PIPELINE_NODE_WIDTH,
    remove_node_and_reconnect,
    validate_connection,
    type ConnectionValidation,
    type Edge,
} from './graph';
import {
    generate_config,
    generate_nested_config,
    type NestedPipelineConfig,
    type PipelineConfig,
} from './config';
import { pluralize } from './format';
import { tidy_layout } from './layout';

export interface LinkCount {
    input: number;
    output: number;
}

/** Which directions a palette type could link in relative to the selection. */
export interface ConnectionAffinity {
    /** The candidate can feed the selected object. */
    input: boolean;
    /** The selected object can feed the candidate. */
    output: boolean;
}

export interface SchemaUpdate {
    /** Existing nodes that were rebound to a new definition with the same type id. */
    updated: number;
    /** Nodes removed because the loaded schema no longer declares their type. */
    removed: number;
    /** Links removed because one of their endpoints disappeared. */
    edges_removed: number;
}

export interface ConfigLoadResult {
    ok: boolean;
    message: string;
    /** Number of canvas objects and links the configuration produced. */
    nodes: number;
    edges: number;
    /** Declared types that the active object schema does not know. */
    unknown_types: string[];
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
    connection_affinity: (type_id: string) => ConnectionAffinity;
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
    export_nested_config: () => NestedPipelineConfig;
    load_config: (config: PipelineConfig) => ConfigLoadResult;
    apply_schema: (registry?: ObjectTypeRegistry) => SchemaUpdate;
}

export function create_pipeline_controller(
    registry: RegistrySource = object_type_registry,
    options: PipelineControllerOptions = {},
): PipelineController {
    const get_registry = typeof registry === 'function' ? registry : () => registry;
    const enforce_acyclic = options.enforce_acyclic ?? (() => true);

    // Nodes and links move together. Keeping them in one signal means rapid
    // calls in the same batch (two drops, a drop plus a link, ...) always
    // validate against the state the previous call produced instead of a stale
    // pair of snapshots.
    const [state, set_state] = createSignal<{ nodes: PipelineNode[]; edges: Edge[] }>({
        nodes: [],
        edges: [],
    });
    const nodes = (): PipelineNode[] => state().nodes;
    const edges = (): Edge[] => state().edges;

    const set_nodes = (
        updater: (current_nodes: PipelineNode[], current_edges: Edge[]) => PipelineNode[],
    ): void => {
        set_state((current) => {
            const next_nodes = updater(current.nodes, current.edges);
            return next_nodes === current.nodes ? current : { ...current, nodes: next_nodes };
        });
    };

    const set_edges = (
        updater: (current_edges: Edge[], current_nodes: PipelineNode[]) => Edge[],
    ): void => {
        set_state((current) => {
            const next_edges = updater(current.edges, current.nodes);
            return next_edges === current.edges ? current : { ...current, edges: next_edges };
        });
    };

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

    /**
     * Preview one palette type against the selected object. The check mirrors
     * link validation at the type level and stops at slot capacity: concrete
     * duplicates and cycles depend on the instance that is eventually dropped.
     */
    function connection_affinity(type_id: string): ConnectionAffinity {
        const anchor = selected_node();
        const candidate = get_registry().get(type_id);
        if (!anchor || !candidate) {
            return { input: false, output: false };
        }

        const counts = link_counts().get(anchor.id) ?? { input: 0, output: 0 };

        return {
            input:
                counts.input < anchor.object_type.max_inputs &&
                can_link_types(candidate, anchor.object_type),
            output:
                counts.output < anchor.object_type.max_outputs &&
                can_link_types(anchor.object_type, candidate),
        };
    }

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

    function select_node(id: string | null): void {
        set_selected_id(id);
    }

    function add_node(type_id: string, center: NodePosition): PipelineNode | undefined {
        const object_type = get_registry().get(type_id);
        if (!object_type || object_type.is_builtin) {
            return undefined;
        }

        let placed_node: PipelineNode | undefined;
        set_state((current) => {
            const count =
                current.nodes.filter((node) => node.object_type.id === type_id).length + 1;
            const node = new PipelineNode(
                `${object_type.id}-${random_id_suffix()}`,
                object_type,
                `${object_type.name} ${count}`,
                { x: 0, y: 0 },
                object_type.create_default_properties(),
            );

            placed_node = node.with_position({
                x: Math.round(center.x - PIPELINE_NODE_WIDTH / 2),
                y: Math.round(center.y - node.card_height / 2),
            });

            const next_nodes = [...current.nodes, placed_node];
            const next_edges = auto_connect(next_nodes, current.edges, placed_node.id, undefined, {
                enforce_acyclic: enforce_acyclic(),
            });

            return {
                nodes: make_room_for_node(next_nodes, placed_node.id),
                edges: next_edges,
            };
        });

        if (placed_node) {
            set_selected_id(placed_node.id);
        }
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
        let deleted = false;
        set_state((current) => {
            const node = current.nodes.find((candidate) => candidate.id === id);
            if (!node || node.is_builtin) {
                return current;
            }

            deleted = true;
            return {
                nodes: current.nodes.filter((candidate) => candidate.id !== id),
                edges: remove_node_and_reconnect(current.nodes, current.edges, id, {
                    enforce_acyclic: enforce_acyclic(),
                }),
            };
        });

        if (deleted && selected_id() === id) {
            set_selected_id(null);
        }
    }

    function add_link(from_id: string, to_id: string): ConnectionValidation {
        const rules = { enforce_acyclic: enforce_acyclic() };

        // Validate and add inside the updater. Signals batch reads, so two
        // rapid calls could otherwise both validate against the same snapshot
        // and add a duplicate link or overflow a slot.
        let applied: ConnectionValidation = {
            ok: false,
            reason: 'Both objects must exist on the canvas.',
        };
        set_edges((current_edges, current_nodes) => {
            applied = validate_connection(current_nodes, current_edges, from_id, to_id, rules);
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
        set_state((current) => ({
            ...current,
            nodes: tidy_layout(current.nodes, current.edges),
        }));
    }

    function reset(): void {
        set_state({ nodes: [], edges: [] });
        set_selected_id(null);
        set_pipeline_name('Untitled pipeline');
    }

    /**
     * Replace the canvas with a parsed configuration. The document is applied
     * atomically: unknown object types reject the whole upload instead of
     * silently dropping graph parts.
     */
    function load_config(config: PipelineConfig): ConfigLoadResult {
        const active = get_registry();
        const unknown_types = [
            ...new Set(
                config.nodes.map((node) => node.type).filter((type_id) => !active.get(type_id)),
            ),
        ];

        if (unknown_types.length > 0) {
            return {
                ok: false,
                message: `Unknown object ${pluralize(
                    unknown_types.length,
                    'type',
                )}: ${unknown_types.join(', ')}.`,
                nodes: 0,
                edges: 0,
                unknown_types,
            };
        }

        const skipped_ids = new Set<string>();
        const imported_nodes: PipelineNode[] = [];

        config.nodes.forEach((serialized, index) => {
            const object_type = active.require(serialized.type);

            // Built-in entry/exit types are reserved identifiers, not canvas
            // objects, so a declaration for one is skipped with its links.
            if (object_type.is_builtin) {
                skipped_ids.add(serialized.id);
                return;
            }

            let node = new PipelineNode(
                serialized.id,
                object_type,
                serialized.label || serialized.id,
                {
                    x: index * (PIPELINE_NODE_WIDTH + NODE_GAP * 2),
                    y: 0,
                },
                {},
            );

            for (const [key, value] of Object.entries(serialized.properties)) {
                const property = object_type.property(key);
                const stored_value =
                    property?.type === 'json' && value !== null && typeof value === 'object'
                        ? JSON.stringify(value)
                        : value;

                node = node.with_property(key, stored_value);
            }

            imported_nodes.push(node);
        });

        const imported_ids = new Set(imported_nodes.map((node) => node.id));
        const imported_edges = deduplicate_edges(
            config.edges
                .filter((edge) => imported_ids.has(edge.from) && imported_ids.has(edge.to))
                .map((edge) => ({
                    id: edge_id(edge.from, edge.to),
                    from: edge.from,
                    to: edge.to,
                })),
        );
        const laid_out_nodes = tidy_layout(imported_nodes, imported_edges);

        set_state({ nodes: laid_out_nodes, edges: imported_edges });
        set_selected_id(null);
        set_pipeline_name(config.name || 'Imported pipeline');

        const skipped = skipped_ids.size;
        const message = `Loaded ${pluralize(
            laid_out_nodes.length,
            'object',
        )} and ${pluralize(imported_edges.length, 'link')} from the configuration${
            skipped > 0 ? ` (${pluralize(skipped, 'built-in declaration')} skipped)` : ''
        }.`;

        return {
            ok: true,
            message,
            nodes: laid_out_nodes.length,
            edges: imported_edges.length,
            unknown_types: [],
        };
    }

    function export_config(): PipelineConfig {
        return generate_config(pipeline_name(), nodes(), deduplicate_edges(edges()));
    }

    function export_nested_config(): NestedPipelineConfig {
        return generate_nested_config(nodes(), deduplicate_edges(edges()));
    }

    /**
     * Reconcile the canvas with the active registry after a schema load.
     * Instances whose type id still exists are rebound to the new definition so
     * the palette, inspector, and export all use the uploaded schema. Instances
     * whose type disappeared are removed together with their links.
     */
    function apply_schema(registry_override?: ObjectTypeRegistry): SchemaUpdate {
        const active = registry_override ?? get_registry();
        let updated = 0;
        let removed = 0;
        let edges_removed = 0;
        let next_ids = new Set<string>();

        set_state((current) => {
            const next_nodes: PipelineNode[] = [];

            for (const node of current.nodes) {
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

            next_ids = new Set(next_nodes.map((node) => node.id));
            const next_edges = current.edges.filter(
                (edge) => next_ids.has(edge.from) && next_ids.has(edge.to),
            );
            edges_removed = current.edges.length - next_edges.length;

            return { nodes: next_nodes, edges: next_edges };
        });

        if (selected_id() && !next_ids.has(selected_id()!)) {
            set_selected_id(null);
        }

        return { updated, removed, edges_removed };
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
        connection_affinity,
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
        export_nested_config,
        load_config,
        apply_schema,
    };
}
