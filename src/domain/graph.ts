import { PipelineNode } from './node';
import { pluralize } from './format';
import { PIPELINE_NODE_HEIGHT, PIPELINE_NODE_WIDTH } from './dimensions';

export { PIPELINE_NODE_HEIGHT, PIPELINE_NODE_WIDTH };

export interface Edge {
    id: string;
    from: string;
    to: string;
}

export interface Point {
    x: number;
    y: number;
}

export const SNAP_RADIUS = 280;

export function edge_id(from: string, to: string): string {
    return `${from}->${to}`;
}

export interface ConnectionValidation {
    ok: boolean;
    reason: string;
}

export interface ConnectionRules {
    /** When false, feedback loops are permitted instead of rejected. */
    enforce_acyclic?: boolean;
}

/**
 * Manual links use the same port rules as auto-linking. A link is rejected if
 * it would duplicate an existing path or, unless loops are enabled, introduce a
 * cycle.
 */
export function validate_connection(
    nodes: PipelineNode[],
    edges: Edge[],
    from_id: string,
    to_id: string,
    rules: ConnectionRules = {},
): ConnectionValidation {
    const from_node = nodes.find((node) => node.id === from_id);
    const to_node = nodes.find((node) => node.id === to_id);

    if (!from_node || !to_node) {
        return { ok: false, reason: 'Both objects must exist on the canvas.' };
    }
    if (from_id === to_id) {
        return { ok: false, reason: 'An object cannot link to itself.' };
    }
    if (!from_node.accepts_output) {
        return { ok: false, reason: `${from_node.label} has no output port.` };
    }
    if (!to_node.accepts_input) {
        return { ok: false, reason: `${to_node.label} has no input port.` };
    }
    if (edges.some((edge) => edge.from === from_id && edge.to === to_id)) {
        return { ok: false, reason: 'These objects are already linked.' };
    }
    const output_links = edges.filter((edge) => edge.from === from_id).length;
    if (output_links >= from_node.object_type.max_outputs) {
        return {
            ok: false,
            reason: `${from_node.label} already uses all ${pluralize(
                from_node.object_type.max_outputs,
                'output slot',
            )}.`,
        };
    }
    const input_links = edges.filter((edge) => edge.to === to_id).length;
    if (input_links >= to_node.object_type.max_inputs) {
        return {
            ok: false,
            reason: `${to_node.label} already uses all ${pluralize(
                to_node.object_type.max_inputs,
                'input slot',
            )}.`,
        };
    }
    if (path_exists(edges, from_id, to_id)) {
        return { ok: false, reason: 'These objects are already connected through the graph.' };
    }
    if ((rules.enforce_acyclic ?? true) && path_exists(edges, to_id, from_id)) {
        return { ok: false, reason: 'That link would create a cycle.' };
    }

    return { ok: true, reason: '' };
}

export function input_port(node: PipelineNode): Point {
    return input_port_at(node, 0.5);
}

export function output_port(node: PipelineNode): Point {
    return output_port_at(node, 0.5);
}

/**
 * Evenly spread connection points over an edge. Slot 0.5 is the centre, which
 * keeps single links on the middle of the object edge.
 */
export function port_slot(index: number, count: number): number {
    return (index + 1) / (count + 1);
}

/**
 * An edge always shows its linked dots, but the schema declares how many slots
 * exist in total. Links and empty dots share the same positions.
 */
export function endpoint_slot_count(linked: number, capacity: number): number {
    return Math.max(linked, capacity);
}

export function input_port_at(node: PipelineNode, slot: number): Point {
    return {
        x: node.position.x,
        y: node.position.y + node.card_height * slot,
    };
}

export function output_port_at(node: PipelineNode, slot: number): Point {
    return {
        x: node.position.x + PIPELINE_NODE_WIDTH,
        y: node.position.y + node.card_height * slot,
    };
}

export interface EdgePorts {
    from: Point;
    to: Point;
}

/**
 * Resolve one port point per link endpoint. Links leave the right edge and
 * arrive on the left edge, and each link gets its own dot in that column.
 */
export function resolve_edge_ports(edges: Edge[], nodes: PipelineNode[]): Map<string, EdgePorts> {
    const nodes_by_id = new Map(nodes.map((node) => [node.id, node]));
    const outgoing_edges = new Map<string, Edge[]>();
    const incoming_edges = new Map<string, Edge[]>();

    for (const edge of edges) {
        const outgoing = outgoing_edges.get(edge.from) ?? [];
        outgoing.push(edge);
        outgoing_edges.set(edge.from, outgoing);

        const incoming = incoming_edges.get(edge.to) ?? [];
        incoming.push(edge);
        incoming_edges.set(edge.to, incoming);
    }

    /**
     * Sort slots by the position of the object at the other end of each link.
     * Higher targets take higher dots, which keeps fan-out and fan-in links
     * from crossing each other.
     */
    const compare_endpoint = (left: Edge, right: Edge, side: 'from' | 'to'): number => {
        const left_node = nodes_by_id.get(side === 'from' ? left.from : left.to);
        const right_node = nodes_by_id.get(side === 'from' ? right.from : right.to);
        const left_y = left_node?.position.y ?? 0;
        const right_y = right_node?.position.y ?? 0;

        if (left_y !== right_y) {
            return left_y - right_y;
        }

        const left_x = left_node?.position.x ?? 0;
        const right_x = right_node?.position.x ?? 0;

        if (left_x !== right_x) {
            return left_x - right_x;
        }

        return left.id.localeCompare(right.id);
    };

    for (const outgoing of outgoing_edges.values()) {
        outgoing.sort((left, right) => compare_endpoint(left, right, 'to'));
    }
    for (const incoming of incoming_edges.values()) {
        incoming.sort((left, right) => compare_endpoint(left, right, 'from'));
    }

    const ports = new Map<string, EdgePorts>();

    for (const edge of edges) {
        const from_node = nodes_by_id.get(edge.from);
        const to_node = nodes_by_id.get(edge.to);
        if (!from_node || !to_node) {
            continue;
        }

        const outgoing = outgoing_edges.get(edge.from) ?? [];
        const incoming = incoming_edges.get(edge.to) ?? [];
        const from_slots = endpoint_slot_count(outgoing.length, from_node.object_type.max_outputs);
        const to_slots = endpoint_slot_count(incoming.length, to_node.object_type.max_inputs);
        const from_slot = port_slot(outgoing.indexOf(edge), from_slots);
        const to_slot = port_slot(incoming.indexOf(edge), to_slots);

        ports.set(edge.id, {
            from: output_port_at(from_node, from_slot),
            to: input_port_at(to_node, to_slot),
        });
    }

    return ports;
}

interface NodeRect {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

export const NODE_GAP = 56;

function node_rect(position: Point, height: number): NodeRect {
    return {
        left: position.x,
        top: position.y,
        right: position.x + PIPELINE_NODE_WIDTH,
        bottom: position.y + height,
    };
}

function overlaps_vertically(left: NodeRect, right: NodeRect): boolean {
    return left.top < right.bottom && left.bottom > right.top;
}

function needs_horizontal_room(left: NodeRect, right: NodeRect, gap: number): boolean {
    return left.left < right.right + gap && left.right + gap > right.left;
}

function rect_center_x(rect: NodeRect): number {
    return (rect.left + rect.right) / 2;
}

/**
 * Insertion layout for a newly dropped object. Objects sharing the same row are
 * pushed sideways when the new object would sit closer than the minimum gap.
 * Pushes cascade through neighbouring objects, so the new node is squeezed in
 * without overlapping anything.
 */
export function make_room_for_node(
    nodes: PipelineNode[],
    anchor_id: string,
    gap = NODE_GAP,
): PipelineNode[] {
    const anchor = nodes.find((node) => node.id === anchor_id);
    if (!anchor) {
        return nodes;
    }

    const positions = new Map(nodes.map((node) => [node.id, { ...node.position }]));
    const nodes_by_id = new Map(nodes.map((node) => [node.id, node]));
    const anchor_rect = node_rect(anchor.position, anchor.card_height);
    const rect_of = (id: string): NodeRect =>
        node_rect(positions.get(id)!, nodes_by_id.get(id)!.card_height);

    const move = (id: string, delta_x: number): void => {
        const position = positions.get(id)!;
        position.x += delta_x;
    };

    const cascade = (direction: -1 | 1, start_id: string): void => {
        const queue = [start_id];
        let steps = 0;
        const max_steps = nodes.length * nodes.length * 2 + 32;

        while (queue.length && steps < max_steps) {
            steps += 1;
            const current_id = queue.shift()!;
            const current = rect_of(current_id);

            for (const node of nodes) {
                if (node.id === current_id || node.id === anchor_id) {
                    continue;
                }

                const other = rect_of(node.id);
                if (!overlaps_vertically(current, other)) {
                    continue;
                }

                if (direction > 0) {
                    if (rect_center_x(other) <= rect_center_x(current)) {
                        continue;
                    }

                    const required_left = current.right + gap;
                    if (other.left < required_left) {
                        move(node.id, required_left - other.left);
                        queue.push(node.id);
                    }
                } else {
                    if (rect_center_x(other) >= rect_center_x(current)) {
                        continue;
                    }

                    const required_right = current.left - gap;
                    if (other.right > required_right) {
                        move(node.id, required_right - other.right);
                        queue.push(node.id);
                    }
                }
            }
        }
    };

    const left_colliders: string[] = [];
    const right_colliders: string[] = [];

    for (const node of nodes) {
        if (node.id === anchor_id) {
            continue;
        }

        const rect = rect_of(node.id);
        if (!overlaps_vertically(anchor_rect, rect)) {
            continue;
        }
        if (!needs_horizontal_room(anchor_rect, rect, gap)) {
            continue;
        }

        if (rect_center_x(rect) < rect_center_x(anchor_rect)) {
            left_colliders.push(node.id);
        } else {
            right_colliders.push(node.id);
        }
    }

    // Handle the closest neighbours first so pushes stay as small as possible.
    left_colliders.sort(
        (left, right) => rect_center_x(rect_of(right)) - rect_center_x(rect_of(left)),
    );
    right_colliders.sort(
        (left, right) => rect_center_x(rect_of(left)) - rect_center_x(rect_of(right)),
    );

    for (const id of left_colliders) {
        const rect = rect_of(id);
        const required_right = anchor_rect.left - gap;
        if (rect.right > required_right) {
            move(id, required_right - rect.right);
            cascade(-1, id);
        }
    }

    for (const id of right_colliders) {
        const rect = rect_of(id);
        const required_left = anchor_rect.right + gap;
        if (rect.left < required_left) {
            move(id, required_left - rect.left);
            cascade(1, id);
        }
    }

    return nodes.map((node) => {
        const position = positions.get(node.id)!;
        if (position.x === node.position.x && position.y === node.position.y) {
            return node;
        }

        return node.with_position({
            x: Math.round(position.x),
            y: Math.round(position.y),
        });
    });
}

export function distance(left: Point, right: Point): number {
    return Math.hypot(left.x - right.x, left.y - right.y);
}

/**
 * Insert a new node into the graph by snapping it to the nearest compatible
 * neighbours. The rules deliberately mirror manual linking: every proposed
 * edge goes through `validate_connection`, so auto-linking cannot create a
 * duplicate, overflow a slot, or close a cycle that the Link tool would reject.
 *
 * 1. Split the nearest direct link when the node has both ports. This keeps
 *    existing chains intact even when the endpoints are farther apart than the
 *    snap radius, because the slot is freed by removing the split link.
 * 2. Otherwise connect the nearest compatible upstream/downstream pair.
 * 3. Sources and sinks fall back to the nearest free port anywhere on the
 *    canvas, so terminal objects are not left disconnected.
 */
export function auto_connect(
    nodes: PipelineNode[],
    edges: Edge[],
    new_node_id: string,
    snap_radius = SNAP_RADIUS,
    rules: ConnectionRules = {},
): Edge[] {
    const new_node = nodes.find((node) => node.id === new_node_id);
    if (!new_node || new_node.is_builtin) {
        return edges;
    }

    const wants_input =
        new_node.accepts_input &&
        input_link_count(edges, new_node.id) < new_node.object_type.max_inputs;
    const wants_output =
        new_node.accepts_output &&
        output_link_count(edges, new_node.id) < new_node.object_type.max_outputs;

    if (!wants_input && !wants_output) {
        return edges;
    }

    const nodes_by_id = new Map(nodes.map((node) => [node.id, node]));
    const new_input = input_port(new_node);
    const new_output = output_port(new_node);

    const upstream_candidates = wants_input
        ? nodes
              .filter((node) => node.id !== new_node.id && node.accepts_output)
              .map((node) => ({
                  node,
                  distance: distance(output_port(node), new_input),
              }))
              .sort(compare_candidates)
        : [];
    const downstream_candidates = wants_output
        ? nodes
              .filter((node) => node.id !== new_node.id && node.accepts_input)
              .map((node) => ({
                  node,
                  distance: distance(new_output, input_port(node)),
              }))
              .sort(compare_candidates)
        : [];

    // 1. Prefer splitting an existing direct link near the drop point.
    if (wants_input && wants_output) {
        const split = nearest_split_edge(nodes_by_id, edges, new_node, snap_radius);
        if (
            split &&
            !pair_would_cycle(
                edges.filter((edge) => edge.id !== split.edge.id),
                split.from_node,
                split.to_node,
                rules,
            )
        ) {
            const base_edges = edges.filter((edge) => edge.id !== split.edge.id);
            const applied = apply_connections(
                nodes,
                base_edges,
                new_node,
                split.from_node,
                split.to_node,
                rules,
            );

            if (applied.added_upstream && applied.added_downstream) {
                return deduplicate_edges(applied.edges);
            }
        }
    }

    // 2. Connect the nearest pair that can accept a link in both directions.
    const nearby_upstream = upstream_candidates.filter(
        (candidate) => candidate.distance <= snap_radius,
    );
    const nearby_downstream = downstream_candidates.filter(
        (candidate) => candidate.distance <= snap_radius,
    );

    let upstream: LinkCandidate | undefined;
    let downstream: LinkCandidate | undefined;

    if (nearby_upstream.length > 0 && nearby_downstream.length > 0) {
        let best_score = Number.POSITIVE_INFINITY;

        for (const candidate_upstream of nearby_upstream) {
            if (!has_free_output(candidate_upstream.node, edges)) {
                continue;
            }

            for (const candidate_downstream of nearby_downstream) {
                if (candidate_downstream.node.id === candidate_upstream.node.id) {
                    continue;
                }
                // A direct link would be split above. Adding both halves while
                // leaving it in place would create a parallel path instead.
                if (
                    edges.some(
                        (edge) =>
                            edge.from === candidate_upstream.node.id &&
                            edge.to === candidate_downstream.node.id,
                    )
                ) {
                    continue;
                }
                if (!has_free_input(candidate_downstream.node, edges)) {
                    continue;
                }
                if (
                    pair_would_cycle(
                        edges,
                        candidate_upstream.node,
                        candidate_downstream.node,
                        rules,
                    )
                ) {
                    continue;
                }

                const score = candidate_upstream.distance + candidate_downstream.distance;
                if (score < best_score) {
                    best_score = score;
                    upstream = candidate_upstream;
                    downstream = candidate_downstream;
                }
            }
        }

        if (upstream && downstream) {
            const applied = apply_connections(
                nodes,
                edges,
                new_node,
                upstream.node,
                downstream.node,
                rules,
            );

            if (applied.added_upstream && applied.added_downstream) {
                return deduplicate_edges(applied.edges);
            }

            upstream = undefined;
            downstream = undefined;
        }
    }

    // 3. Fall back to whichever side is available. Terminal objects search the
    //    whole canvas; transforms respect the snap radius.
    const is_sink = wants_input && !new_node.accepts_output;
    const is_source = wants_output && !new_node.accepts_input;

    if (is_sink) {
        upstream = upstream_candidates.find((candidate) => has_free_output(candidate.node, edges));
    } else if (is_source) {
        downstream = downstream_candidates.find((candidate) =>
            has_free_input(candidate.node, edges),
        );
    } else {
        upstream = nearby_upstream.find((candidate) => has_free_output(candidate.node, edges));
        downstream = nearby_downstream.find((candidate) => has_free_input(candidate.node, edges));

        if (upstream && downstream) {
            const same_node = upstream.node.id === downstream.node.id;
            // Do not build a parallel path around a link that is still present.
            const parallel = edges.some(
                (edge) => edge.from === upstream!.node.id && edge.to === downstream!.node.id,
            );
            const cyclic = pair_would_cycle(edges, upstream.node, downstream.node, rules);

            if (same_node || parallel || cyclic) {
                if (upstream.distance <= downstream.distance) {
                    downstream = undefined;
                } else {
                    upstream = undefined;
                }
            }
        }
    }

    return deduplicate_edges(
        apply_connections(nodes, edges, new_node, upstream?.node, downstream?.node, rules).edges,
    );
}

interface LinkCandidate {
    node: PipelineNode;
    distance: number;
}

function compare_candidates(left: LinkCandidate, right: LinkCandidate): number {
    return left.distance - right.distance || left.node.id.localeCompare(right.node.id);
}

function input_link_count(edges: Edge[], id: string): number {
    return edges.filter((edge) => edge.to === id).length;
}

function output_link_count(edges: Edge[], id: string): number {
    return edges.filter((edge) => edge.from === id).length;
}

function has_free_input(node: PipelineNode, edges: Edge[]): boolean {
    return input_link_count(edges, node.id) < node.object_type.max_inputs;
}

function has_free_output(node: PipelineNode, edges: Edge[]): boolean {
    return output_link_count(edges, node.id) < node.object_type.max_outputs;
}

function point_to_segment_distance(point: Point, start: Point, end: Point): number {
    const delta_x = end.x - start.x;
    const delta_y = end.y - start.y;
    const length_squared = delta_x * delta_x + delta_y * delta_y;

    if (length_squared === 0) {
        return distance(point, start);
    }

    const projection =
        ((point.x - start.x) * delta_x + (point.y - start.y) * delta_y) / length_squared;
    const clamped = Math.max(0, Math.min(1, projection));

    return distance(point, {
        x: start.x + clamped * delta_x,
        y: start.y + clamped * delta_y,
    });
}

interface EdgeSplit {
    edge: Edge;
    from_node: PipelineNode;
    to_node: PipelineNode;
    distance: number;
}

function nearest_split_edge(
    nodes_by_id: Map<string, PipelineNode>,
    edges: Edge[],
    new_node: PipelineNode,
    snap_radius: number,
): EdgeSplit | undefined {
    const center = {
        x: new_node.position.x + PIPELINE_NODE_WIDTH / 2,
        y: new_node.position.y + new_node.card_height / 2,
    };
    let nearest: EdgeSplit | undefined;

    for (const edge of edges) {
        if (edge.from === new_node.id || edge.to === new_node.id) {
            continue;
        }

        const from_node = nodes_by_id.get(edge.from);
        const to_node = nodes_by_id.get(edge.to);
        if (!from_node || !to_node) {
            continue;
        }
        if (!from_node.accepts_output || !to_node.accepts_input) {
            continue;
        }

        const edge_distance = point_to_segment_distance(
            center,
            output_port(from_node),
            input_port(to_node),
        );

        if (edge_distance > snap_radius) {
            continue;
        }
        if (
            !nearest ||
            edge_distance < nearest.distance ||
            (edge_distance === nearest.distance && edge.id.localeCompare(nearest.edge.id) < 0)
        ) {
            nearest = { edge, from_node, to_node, distance: edge_distance };
        }
    }

    return nearest;
}

interface AppliedConnections {
    edges: Edge[];
    added_upstream: boolean;
    added_downstream: boolean;
}

/**
 * Both halves of an insertion are individually valid, but together they close
 * a loop when the downstream object can already reach the upstream one. This
 * check mirrors the "would create a cycle" rule in `validate_connection`.
 */
function pair_would_cycle(
    edges: Edge[],
    upstream: PipelineNode,
    downstream: PipelineNode,
    rules: ConnectionRules,
): boolean {
    if (!(rules.enforce_acyclic ?? true)) {
        return false;
    }

    return upstream.id === downstream.id || path_exists(edges, downstream.id, upstream.id);
}

/** Add each requested link only when the manual link rules accept it. */
function apply_connections(
    nodes: PipelineNode[],
    base_edges: Edge[],
    new_node: PipelineNode,
    upstream?: PipelineNode,
    downstream?: PipelineNode,
    rules: ConnectionRules = {},
): AppliedConnections {
    const next_edges = [...base_edges];
    let added_upstream = false;
    let added_downstream = false;

    if (upstream) {
        const validation = validate_connection(nodes, next_edges, upstream.id, new_node.id, rules);
        if (validation.ok) {
            next_edges.push({
                id: edge_id(upstream.id, new_node.id),
                from: upstream.id,
                to: new_node.id,
            });
            added_upstream = true;
        }
    }

    if (downstream) {
        const validation = validate_connection(
            nodes,
            next_edges,
            new_node.id,
            downstream.id,
            rules,
        );
        if (validation.ok) {
            next_edges.push({
                id: edge_id(new_node.id, downstream.id),
                from: new_node.id,
                to: downstream.id,
            });
            added_downstream = true;
        }
    }

    return { edges: next_edges, added_upstream, added_downstream };
}

/**
 * Remove a node and reconnect its neighbours. Every candidate bridge goes
 * through `validate_connection`, so deleting a busy object cannot create a
 * duplicate path, overflow a slot, or restore a cycle that the manual Link
 * tool would reject.
 */
export function remove_node_and_reconnect(
    nodes: PipelineNode[],
    edges: Edge[],
    node_id: string,
    rules: ConnectionRules = {},
): Edge[] {
    const incoming = [
        ...new Set(edges.filter((edge) => edge.to === node_id).map((edge) => edge.from)),
    ];
    const outgoing = [
        ...new Set(edges.filter((edge) => edge.from === node_id).map((edge) => edge.to)),
    ];
    const next_edges = edges.filter((edge) => edge.from !== node_id && edge.to !== node_id);

    for (const from of incoming) {
        for (const to of outgoing) {
            // Use the same rules as manual linking so a bridge can never
            // duplicate a path, overflow a slot, or introduce a cycle.
            const validation = validate_connection(nodes, next_edges, from, to, rules);
            if (!validation.ok) {
                continue;
            }

            next_edges.push({ id: edge_id(from, to), from, to });
        }
    }

    return deduplicate_edges(next_edges);
}

export function path_exists(edges: Edge[], from: string, to: string): boolean {
    if (from === to) {
        return true;
    }

    const adjacency = new Map<string, string[]>();
    for (const edge of edges) {
        const targets = adjacency.get(edge.from) ?? [];
        targets.push(edge.to);
        adjacency.set(edge.from, targets);
    }

    const queue = [from];
    const visited = new Set<string>([from]);

    while (queue.length) {
        const current = queue.shift()!;
        for (const next of adjacency.get(current) ?? []) {
            if (next === to) {
                return true;
            }
            if (!visited.has(next)) {
                visited.add(next);
                queue.push(next);
            }
        }
    }

    return false;
}

export interface CycleMembership {
    /** Nodes that participate in at least one loop. */
    nodes: Set<string>;
    /** Edges that close a loop, i.e. there is a path back to their source. */
    edges: Set<string>;
}

/**
 * Find every edge that is part of a cycle and the nodes on those loops. An
 * edge belongs to a cycle when its target can reach its source again, which
 * also works for parallel paths and self links.
 */
export function find_cycles(edges: Edge[]): CycleMembership {
    const cycle_edges = new Set<string>();
    const cycle_nodes = new Set<string>();

    for (const edge of edges) {
        if (!path_exists(edges, edge.to, edge.from)) {
            continue;
        }
        cycle_edges.add(edge.id);
        cycle_nodes.add(edge.from);
        cycle_nodes.add(edge.to);
    }

    return { nodes: cycle_nodes, edges: cycle_edges };
}

export function deduplicate_edges(edges: Edge[]): Edge[] {
    const seen = new Set<string>();
    return edges.filter((edge) => {
        if (seen.has(edge.id)) {
            return false;
        }
        seen.add(edge.id);
        return true;
    });
}

export type LinkRouting = 'curved' | 'orthogonal';

const ORTHOGONAL_STUB = 28;

function edge_controls(from: Point, to: Point): { first: Point; second: Point } {
    const horizontal_offset = Math.max(54, Math.abs(to.x - from.x) * 0.42);
    const sign = to.x >= from.x ? 1 : -1;

    return {
        first: { x: from.x + horizontal_offset * sign, y: from.y },
        second: { x: to.x - horizontal_offset * sign, y: to.y },
    };
}

/**
 * Orthogonal links use right-angled segments. A forward link turns at the
 * horizontal midpoint; a backward or very short link detours through a stub on
 * each end so the line still leaves and enters on the correct edges.
 */
function orthogonal_path(from: Point, to: Point): string {
    const mid_y = (from.y + to.y) / 2;

    if (to.x - from.x < ORTHOGONAL_STUB * 2) {
        return [
            `M ${from.x} ${from.y}`,
            `H ${from.x + ORTHOGONAL_STUB}`,
            `V ${mid_y}`,
            `H ${to.x - ORTHOGONAL_STUB}`,
            `V ${to.y}`,
            `H ${to.x}`,
        ].join(' ');
    }

    const mid_x = (from.x + to.x) / 2;

    return [`M ${from.x} ${from.y}`, `H ${mid_x}`, `V ${to.y}`, `H ${to.x}`].join(' ');
}

export function edge_path(from: Point, to: Point, routing: LinkRouting = 'curved'): string {
    if (routing === 'orthogonal') {
        return orthogonal_path(from, to);
    }

    const { first, second } = edge_controls(from, to);

    return `M ${from.x} ${from.y} C ${first.x} ${first.y}, ${second.x} ${second.y}, ${to.x} ${to.y}`;
}

/** Point halfway along the link, used to anchor the delete button. */
export function edge_midpoint(from: Point, to: Point, routing: LinkRouting = 'curved'): Point {
    if (routing === 'orthogonal') {
        return {
            x: (from.x + to.x) / 2,
            y: (from.y + to.y) / 2,
        };
    }

    const { first, second } = edge_controls(from, to);

    return {
        x: (from.x + 3 * first.x + 3 * second.x + to.x) / 8,
        y: (from.y + 3 * first.y + 3 * second.y + to.y) / 8,
    };
}

export function topological_order(nodes: PipelineNode[], edges: Edge[]): PipelineNode[] {
    const indegree = new Map<string, number>(nodes.map((node) => [node.id, 0]));
    const adjacency = new Map<string, string[]>();

    for (const edge of edges) {
        if (!indegree.has(edge.from) || !indegree.has(edge.to)) {
            continue;
        }
        indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1);
        const targets = adjacency.get(edge.from) ?? [];
        targets.push(edge.to);
        adjacency.set(edge.from, targets);
    }

    const nodes_by_id = new Map(nodes.map((node) => [node.id, node]));
    const queue = nodes.filter((node) => (indegree.get(node.id) ?? 0) === 0);
    const ordered: PipelineNode[] = [];

    while (queue.length) {
        const node = queue.shift()!;
        ordered.push(node);
        for (const target of adjacency.get(node.id) ?? []) {
            const next_indegree = (indegree.get(target) ?? 1) - 1;
            indegree.set(target, next_indegree);
            if (next_indegree === 0) {
                const target_node = nodes_by_id.get(target);
                if (target_node) {
                    queue.push(target_node);
                }
            }
        }
    }

    const ordered_ids = new Set(ordered.map((node) => node.id));
    for (const node of nodes) {
        if (!ordered_ids.has(node.id)) {
            ordered.push(node);
            ordered_ids.add(node.id);
        }
    }

    return ordered;
}
