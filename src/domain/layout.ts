import type { PipelineNode, NodePosition } from './node';
import { NODE_GAP, PIPELINE_NODE_HEIGHT, PIPELINE_NODE_WIDTH, type Edge } from './graph';

const LAYOUT_MARGIN = 44;
const COLUMN_GAP = NODE_GAP * 2;
const ROW_GAP = NODE_GAP;

function column_height(count: number): number {
    return count * PIPELINE_NODE_HEIGHT + Math.max(0, count - 1) * ROW_GAP;
}

/**
 * Reflow every object into left-to-right columns based on graph depth. Objects
 * with no incoming links start the first column, and each link step moves one
 * column to the right. Columns are ordered by the vertical centre of their
 * upstream objects to reduce crossings, then centred vertically against the
 * tallest column.
 */
export function tidy_layout(nodes: PipelineNode[], edges: Edge[]): PipelineNode[] {
    if (nodes.length === 0) {
        return nodes;
    }

    const nodes_by_id = new Map(nodes.map((node) => [node.id, node]));
    const incoming = new Map<string, string[]>();
    const outgoing = new Map<string, string[]>();
    const indegree = new Map<string, number>(nodes.map((node) => [node.id, 0]));

    for (const edge of edges) {
        if (!nodes_by_id.has(edge.from) || !nodes_by_id.has(edge.to)) {
            continue;
        }

        const targets = outgoing.get(edge.from) ?? [];
        targets.push(edge.to);
        outgoing.set(edge.from, targets);

        const sources = incoming.get(edge.to) ?? [];
        sources.push(edge.from);
        incoming.set(edge.to, sources);

        indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1);
    }

    const layers = new Map<string, number>(nodes.map((node) => [node.id, 0]));
    const queue = nodes.filter((node) => (indegree.get(node.id) ?? 0) === 0).map((node) => node.id);
    const visited = new Set<string>();

    while (queue.length > 0) {
        const id = queue.shift()!;
        visited.add(id);

        for (const target of outgoing.get(id) ?? []) {
            layers.set(target, Math.max(layers.get(target) ?? 0, (layers.get(id) ?? 0) + 1));

            const remaining = (indegree.get(target) ?? 0) - 1;
            indegree.set(target, remaining);
            if (remaining === 0) {
                queue.push(target);
            }
        }
    }

    // Cycles are rejected when links are created, but keep any stray node in
    // the first column instead of dropping it from the layout.
    const ordered_nodes = [...nodes].sort(
        (left, right) =>
            left.position.y - right.position.y ||
            left.position.x - right.position.x ||
            left.id.localeCompare(right.id),
    );

    const grouped = new Map<number, string[]>();
    for (const node of ordered_nodes) {
        const layer = visited.has(node.id) ? (layers.get(node.id) ?? 0) : 0;
        const column = grouped.get(layer) ?? [];
        column.push(node.id);
        grouped.set(layer, column);
    }

    const layer_numbers = [...grouped.keys()].sort((left, right) => left - right);
    const tallest_column = Math.max(
        ...layer_numbers.map((layer) => column_height(grouped.get(layer)!.length)),
    );

    const min_x = Math.min(...nodes.map((node) => node.position.x));
    const min_y = Math.min(...nodes.map((node) => node.position.y));
    const origin = {
        x: Math.max(LAYOUT_MARGIN, min_x),
        y: Math.max(LAYOUT_MARGIN, min_y),
    };

    const positions = new Map<string, NodePosition>();

    for (const layer of layer_numbers) {
        const ids = grouped.get(layer)!;

        if (layer > 0) {
            const barycenter = (id: string): number => {
                const parents = incoming.get(id) ?? [];
                const parent_positions = parents
                    .map((parent_id) => positions.get(parent_id))
                    .filter((position): position is NodePosition => position !== undefined);

                if (parent_positions.length === 0) {
                    return nodes_by_id.get(id)?.position.y ?? 0;
                }

                return (
                    parent_positions.reduce((total, position) => total + position.y, 0) /
                    parent_positions.length
                );
            };

            ids.sort((left, right) => {
                const difference = barycenter(left) - barycenter(right);
                if (difference !== 0) {
                    return difference;
                }

                return (
                    (nodes_by_id.get(left)?.position.y ?? 0) -
                        (nodes_by_id.get(right)?.position.y ?? 0) || left.localeCompare(right)
                );
            });
        }

        const height = column_height(ids.length);
        const top = origin.y + (tallest_column - height) / 2;

        ids.forEach((id, index) => {
            positions.set(id, {
                x: origin.x + layer * (PIPELINE_NODE_WIDTH + COLUMN_GAP),
                y: top + index * (PIPELINE_NODE_HEIGHT + ROW_GAP),
            });
        });
    }

    return nodes.map((node) => {
        const position = positions.get(node.id);
        if (!position) {
            return node;
        }

        return node.with_position({
            x: Math.round(position.x),
            y: Math.round(position.y),
        });
    });
}
