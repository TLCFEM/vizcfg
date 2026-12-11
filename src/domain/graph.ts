import { PipelineNode } from './node';
import type { ObjectType } from './object-type';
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
 * Type-level link compatibility, without looking at concrete instances,
 * existing slots, or cycles. This is what "can these object types ever be
 * linked?" means, for example when the palette previews a selection.
 */
export function can_link_types(from: ObjectType, to: ObjectType): boolean {
    return (
        from.accepts_output &&
        to.accepts_input &&
        to.accepts_precondition(from.id) &&
        from.accepts_postcondition(to.id)
    );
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
    if (!to_node.object_type.accepts_precondition(from_node.object_type.id)) {
        return {
            ok: false,
            reason: `${to_node.label} does not accept input from ${from_node.label}.`,
        };
    }
    if (!from_node.object_type.accepts_postcondition(to_node.object_type.id)) {
        return {
            ok: false,
            reason: `${from_node.label} does not emit output to ${to_node.label}.`,
        };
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
 * Connect a newly dropped object to the graph.
 *
 * The behaviour is deliberately ordered and easy to reason about:
 *
 * 1. Insertion — when the object has both ports, was dropped on a link, and the
 *    link's source has no free output slot, the link is replaced by
 *    `upstream -> object -> downstream`. This is the "squeezed into the chain"
 *    case.
 * 2. Adjacency — otherwise the object links to its nearest compatible
 *    upstream/downstream neighbours within the snap radius, filling as many
 *    declared slots as possible. The same reach applies to every object type.
 * 3. Capacity — downstream targets with an empty input slot are filled first.
 *    When every reachable target is full, the existing incoming link nearest
 *    the drop gives up its slot to the new object, but only if that link runs
 *    within the snap radius: a far drop is treated as a new island and never
 *    tears down a link it merely happens to be far away from. Links that keep
 *    an upstream neighbour connected to its existing target are always left
 *    intact.
 *
 * Every candidate edge goes through `validate_connection`, so auto-linking
 * follows exactly the same capacity, duplicate, direction, and cycle rules as
 * manual linking.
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

    const wants_input = new_node.accepts_input && has_free_input(new_node, edges);
    const wants_output = new_node.accepts_output && has_free_output(new_node, edges);
    if (!wants_input && !wants_output) {
        return edges;
    }

    if (wants_input && wants_output) {
        const insertion = find_insertion(nodes, edges, new_node, snap_radius);

        if (insertion) {
            // A free output slot on the upstream object means the drop can
            // become a new branch. Splitting would discard an existing link
            // for no reason, so keep the chain and attach beside it.
            if (has_free_output(insertion.from_node, edges)) {
                const branch = add_valid_link(
                    nodes,
                    edges,
                    insertion.from_node.id,
                    new_node.id,
                    rules,
                );

                if (branch) {
                    return connect_adjacent(nodes, branch, new_node, snap_radius, rules);
                }
            } else {
                const without_link = edges.filter((edge) => edge.id !== insertion.edge.id);
                const first = add_valid_link(
                    nodes,
                    without_link,
                    insertion.from_node.id,
                    new_node.id,
                    rules,
                );
                const second =
                    first && add_valid_link(nodes, first, new_node.id, insertion.to_node.id, rules);

                if (first && second) {
                    return deduplicate_edges(second);
                }
            }
        }
    }

    return connect_adjacent(nodes, edges, new_node, snap_radius, rules);
}

interface LinkCandidate {
    node: PipelineNode;
    distance: number;
}

interface InsertionCandidate {
    edge: Edge;
    from_node: PipelineNode;
    to_node: PipelineNode;
    distance: number;
}

function add_valid_link(
    nodes: PipelineNode[],
    edges: Edge[],
    from_id: string,
    to_id: string,
    rules: ConnectionRules,
): Edge[] | undefined {
    if (!validate_connection(nodes, edges, from_id, to_id, rules).ok) {
        return undefined;
    }

    return [...edges, { id: edge_id(from_id, to_id), from: from_id, to: to_id }];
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

function distance_to_segment(point: Point, start: Point, end: Point): number {
    const delta_x = end.x - start.x;
    const delta_y = end.y - start.y;
    const length_squared = delta_x * delta_x + delta_y * delta_y;

    if (length_squared === 0) {
        return distance(point, start);
    }

    const raw = ((point.x - start.x) * delta_x + (point.y - start.y) * delta_y) / length_squared;
    const position = Math.max(0, Math.min(1, raw));

    return distance(point, {
        x: start.x + position * delta_x,
        y: start.y + position * delta_y,
    });
}

/**
 * Find the link whose path passes closest to the new object's centre. The
 * drop must be within the snap radius of the link; endpoint distance does not
 * matter, because the split frees the slot it needs.
 */
function find_insertion(
    nodes: PipelineNode[],
    edges: Edge[],
    new_node: PipelineNode,
    snap_radius: number,
): InsertionCandidate | undefined {
    const nodes_by_id = new Map(nodes.map((node) => [node.id, node]));
    const center = {
        x: new_node.position.x + PIPELINE_NODE_WIDTH / 2,
        y: new_node.position.y + new_node.card_height / 2,
    };
    let nearest: InsertionCandidate | undefined;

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
        // The upstream has to be able to feed the new object in both the
        // branch and split cases; otherwise a nearer incompatible link would
        // block a slightly farther compatible one.
        if (!can_link_types(from_node.object_type, new_node.object_type)) {
            continue;
        }

        const edge_distance = distance_to_segment(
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

/**
 * True when one of the upstream neighbours the new object just linked to is
 * already feeding this downstream candidate. The existing direct link wins:
 * the new object becomes an additional branch instead of replacing it.
 */
function has_direct_link(edges: Edge[], used_upstream: Set<string>, target_id: string): boolean {
    return edges.some((edge) => edge.to === target_id && used_upstream.has(edge.from));
}

/**
 * Existing incoming links of a full target, ordered by how close their path
 * runs to the dropped object. Replacing the nearest one mirrors the insertion
 * rule: the link the user dropped over gives way first.
 */
function replacement_candidates(
    nodes: PipelineNode[],
    edges: Edge[],
    target: PipelineNode,
    new_node: PipelineNode,
    max_distance: number,
): Edge[] {
    const nodes_by_id = new Map(nodes.map((node) => [node.id, node]));
    const center = {
        x: new_node.position.x + PIPELINE_NODE_WIDTH / 2,
        y: new_node.position.y + new_node.card_height / 2,
    };

    return edges
        .filter((edge) => edge.to === target.id && edge.from !== new_node.id)
        .map((edge) => {
            const source = nodes_by_id.get(edge.from);
            const link_distance = source
                ? distance_to_segment(center, output_port(source), input_port(target))
                : Number.POSITIVE_INFINITY;

            return { edge, distance: link_distance };
        })
        .filter((candidate) => candidate.distance <= max_distance)
        .sort(
            (left, right) =>
                left.distance - right.distance || left.edge.id.localeCompare(right.edge.id),
        )
        .map((candidate) => candidate.edge);
}

function connect_adjacent(
    nodes: PipelineNode[],
    edges: Edge[],
    new_node: PipelineNode,
    snap_radius: number,
    rules: ConnectionRules,
): Edge[] {
    let next_edges = [...edges];
    const used_upstream = new Set(
        edges.filter((edge) => edge.to === new_node.id).map((edge) => edge.from),
    );

    if (new_node.accepts_input) {
        const upstream = nodes
            .filter((node) => node.id !== new_node.id && node.accepts_output)
            .map((node) => ({
                node,
                distance: distance(output_port(node), input_port(new_node)),
            }))
            .sort(compare_candidates);

        for (const candidate of upstream) {
            if (candidate.distance > snap_radius) {
                break;
            }
            if (input_link_count(next_edges, new_node.id) >= new_node.object_type.max_inputs) {
                break;
            }
            if (!has_free_output(candidate.node, next_edges)) {
                continue;
            }

            const with_link = add_valid_link(
                nodes,
                next_edges,
                candidate.node.id,
                new_node.id,
                rules,
            );
            if (with_link) {
                next_edges = with_link;
                used_upstream.add(candidate.node.id);
            }
        }
    }

    if (new_node.accepts_output) {
        const downstream = nodes
            .filter((node) => node.id !== new_node.id && node.accepts_input)
            .map((node) => ({
                node,
                distance: distance(output_port(new_node), input_port(node)),
            }))
            .sort(compare_candidates);

        const connected_targets = new Set<string>();

        // Empty slots come first: use every available input slot within reach
        // before evicting any existing link.
        for (const candidate of downstream) {
            if (candidate.distance > snap_radius) {
                break;
            }
            if (output_link_count(next_edges, new_node.id) >= new_node.object_type.max_outputs) {
                break;
            }
            if (used_upstream.has(candidate.node.id)) {
                continue;
            }
            if (has_direct_link(next_edges, used_upstream, candidate.node.id)) {
                continue;
            }

            if (!has_free_input(candidate.node, next_edges)) {
                continue;
            }

            const with_link = add_valid_link(
                nodes,
                next_edges,
                new_node.id,
                candidate.node.id,
                rules,
            );
            if (with_link) {
                next_edges = with_link;
                connected_targets.add(candidate.node.id);
            }
        }

        // When every reachable slot is full, take the slot of the existing
        // link nearest the drop instead of leaving the new object disconnected
        // -- but only for links the drop actually landed near.
        for (const candidate of downstream) {
            if (candidate.distance > snap_radius) {
                break;
            }
            if (output_link_count(next_edges, new_node.id) >= new_node.object_type.max_outputs) {
                break;
            }
            if (used_upstream.has(candidate.node.id) || connected_targets.has(candidate.node.id)) {
                continue;
            }
            if (has_direct_link(next_edges, used_upstream, candidate.node.id)) {
                continue;
            }

            if (has_free_input(candidate.node, next_edges)) {
                const with_link = add_valid_link(
                    nodes,
                    next_edges,
                    new_node.id,
                    candidate.node.id,
                    rules,
                );
                if (with_link) {
                    next_edges = with_link;
                    connected_targets.add(candidate.node.id);
                }
                continue;
            }

            for (const replacement of replacement_candidates(
                nodes,
                next_edges,
                candidate.node,
                new_node,
                snap_radius,
            )) {
                const without_replacement = next_edges.filter((edge) => edge.id !== replacement.id);
                const with_link = add_valid_link(
                    nodes,
                    without_replacement,
                    new_node.id,
                    candidate.node.id,
                    rules,
                );

                if (with_link) {
                    next_edges = with_link;
                    connected_targets.add(candidate.node.id);
                    break;
                }
            }
        }
    }

    return deduplicate_edges(next_edges);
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
