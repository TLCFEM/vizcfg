import { PipelineNode } from './node';

export interface Edge {
    id: string;
    from: string;
    to: string;
}

export interface Point {
    x: number;
    y: number;
}

export const PIPELINE_NODE_WIDTH = 228;
export const PIPELINE_NODE_HEIGHT = 108;
export const SNAP_RADIUS = 280;

export function edge_id(from: string, to: string): string {
    return `${from}->${to}`;
}

export interface ConnectionValidation {
    ok: boolean;
    reason: string;
}

/**
 * Manual links use the same port rules as auto-linking. A link is rejected if
 * it would duplicate an existing path or introduce a cycle.
 */
export function validate_connection(
    nodes: PipelineNode[],
    edges: Edge[],
    from_id: string,
    to_id: string,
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
    if (path_exists(edges, from_id, to_id)) {
        return { ok: false, reason: 'These objects are already connected through the graph.' };
    }
    if (path_exists(edges, to_id, from_id)) {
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

export function input_port_at(node: PipelineNode, slot: number): Point {
    return {
        x: node.position.x,
        y: node.position.y + PIPELINE_NODE_HEIGHT * slot,
    };
}

export function output_port_at(node: PipelineNode, slot: number): Point {
    return {
        x: node.position.x + PIPELINE_NODE_WIDTH,
        y: node.position.y + PIPELINE_NODE_HEIGHT * slot,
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
    const outgoing_ids = new Map<string, string[]>();
    const incoming_ids = new Map<string, string[]>();

    for (const edge of edges) {
        const outgoing = outgoing_ids.get(edge.from) ?? [];
        outgoing.push(edge.id);
        outgoing_ids.set(edge.from, outgoing);

        const incoming = incoming_ids.get(edge.to) ?? [];
        incoming.push(edge.id);
        incoming_ids.set(edge.to, incoming);
    }

    const ports = new Map<string, EdgePorts>();

    for (const edge of edges) {
        const from_node = nodes_by_id.get(edge.from);
        const to_node = nodes_by_id.get(edge.to);
        if (!from_node || !to_node) {
            continue;
        }

        const outgoing = outgoing_ids.get(edge.from) ?? [];
        const incoming = incoming_ids.get(edge.to) ?? [];
        const from_slot = port_slot(outgoing.indexOf(edge.id), outgoing.length);
        const to_slot = port_slot(incoming.indexOf(edge.id), incoming.length);

        ports.set(edge.id, {
            from: output_port_at(from_node, from_slot),
            to: input_port_at(to_node, to_slot),
        });
    }

    return ports;
}

export function distance(left: Point, right: Point): number {
    return Math.hypot(left.x - right.x, left.y - right.y);
}

/**
 * Insert a new node into the graph by snapping it to the nearest compatible
 * upstream and downstream objects. Objects with no neighbours stay unlinked.
 */
export function auto_connect(
    nodes: PipelineNode[],
    edges: Edge[],
    new_node_id: string,
    snap_radius = SNAP_RADIUS,
): Edge[] {
    const new_node = nodes.find((node) => node.id === new_node_id);
    if (!new_node || new_node.is_builtin) {
        return edges;
    }

    const new_input = input_port(new_node);
    const new_output = output_port(new_node);

    const upstream_candidates = nodes
        .filter((node) => node.id !== new_node.id && node.accepts_output)
        .map((node) => ({
            node,
            distance: distance(output_port(node), new_input),
        }))
        .sort((left, right) => left.distance - right.distance);

    const downstream_candidates = nodes
        .filter((node) => node.id !== new_node.id && node.accepts_input)
        .map((node) => ({
            node,
            distance: distance(new_output, input_port(node)),
        }))
        .sort((left, right) => left.distance - right.distance);

    // Sources only expose an output port, sinks only an input port, and
    // intermediate objects expose both, so a source can never gain an incoming
    // link and a sink can never gain an outgoing one.
    const nearest_upstream = new_node.accepts_input
        ? upstream_candidates.find((candidate) => candidate.distance <= snap_radius)?.node
        : undefined;

    const downstream = new_node.accepts_output
        ? downstream_candidates.find((candidate) => {
              if (candidate.distance > snap_radius) {
                  return false;
              }
              if (nearest_upstream && candidate.node.id === nearest_upstream.id) {
                  return false;
              }
              return (
                  !nearest_upstream || !path_exists(edges, candidate.node.id, nearest_upstream.id)
              );
          })?.node
        : undefined;

    const next_edges = [...edges];

    if (nearest_upstream && downstream) {
        const direct_edge_index = next_edges.findIndex(
            (edge) => edge.from === nearest_upstream.id && edge.to === downstream.id,
        );
        if (direct_edge_index >= 0) {
            next_edges.splice(direct_edge_index, 1);
        }
    }

    if (nearest_upstream && !next_edges.some((edge) => edge.to === new_node.id)) {
        next_edges.push({
            id: edge_id(nearest_upstream.id, new_node.id),
            from: nearest_upstream.id,
            to: new_node.id,
        });
    }

    if (
        downstream &&
        nearest_upstream?.id !== downstream.id &&
        !next_edges.some((edge) => edge.from === new_node.id && edge.to === downstream.id)
    ) {
        if (!path_exists(next_edges, downstream.id, new_node.id)) {
            next_edges.push({
                id: edge_id(new_node.id, downstream.id),
                from: new_node.id,
                to: downstream.id,
            });
        }
    }

    return deduplicate_edges(next_edges);
}

export function remove_node_and_reconnect(edges: Edge[], node_id: string): Edge[] {
    const incoming = edges.filter((edge) => edge.to === node_id).map((edge) => edge.from);
    const outgoing = edges.filter((edge) => edge.from === node_id).map((edge) => edge.to);
    const remaining = edges.filter((edge) => edge.from !== node_id && edge.to !== node_id);
    const next_edges = [...remaining];

    for (const from of new Set(incoming)) {
        for (const to of new Set(outgoing)) {
            if (from === to) {
                continue;
            }
            if (path_exists(next_edges, to, from)) {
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

export function edge_path(from: Point, to: Point): string {
    const horizontal_offset = Math.max(54, Math.abs(to.x - from.x) * 0.42);
    const sign = to.x >= from.x ? 1 : -1;
    const first_control = { x: from.x + horizontal_offset * sign, y: from.y };
    const second_control = { x: to.x - horizontal_offset * sign, y: to.y };

    return `M ${from.x} ${from.y} C ${first_control.x} ${first_control.y}, ${second_control.x} ${second_control.y}, ${to.x} ${to.y}`;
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

    for (const node of nodes) {
        if (!ordered.some((ordered_node) => ordered_node.id === node.id)) {
            ordered.push(node);
        }
    }

    return ordered;
}
