import type { PipelineNode, NodePosition } from './node';
import { NODE_GAP, PIPELINE_NODE_WIDTH, type Edge } from './graph';

const LAYOUT_MARGIN = 44;
const COLUMN_GAP = NODE_GAP * 2;
const ROW_GAP = NODE_GAP;
const COMPONENT_GAP = NODE_GAP * 2;
const ISOLATED_COLUMNS = 4;
const CROSSING_SWEEPS = 4;

interface Component {
    nodes: PipelineNode[];
    edges: Edge[];
}

interface ComponentLayout {
    positions: Map<string, NodePosition>;
    width: number;
    height: number;
}

function column_height(nodes: PipelineNode[]): number {
    return nodes.reduce(
        (height, node, index) => height + node.card_height + (index > 0 ? ROW_GAP : 0),
        0,
    );
}

function column_width(layer_count: number): number {
    return layer_count * PIPELINE_NODE_WIDTH + Math.max(0, layer_count - 1) * COLUMN_GAP;
}

function median(values: number[]): number {
    const sorted = [...values].sort((left, right) => left - right);
    const middle = Math.floor(sorted.length / 2);

    if (sorted.length % 2 === 1) {
        return sorted[middle];
    }

    return (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * L1 isotonic regression: the closest non-decreasing sequence to `values`.
 * Used to move a column towards its neighbours' centerlines without letting
 * cards overlap. Blocks are merged with the pool-adjacent-violators algorithm.
 */
function isotonic_regression(values: number[]): number[] {
    interface Block {
        start: number;
        end: number;
        values: number[];
        level: number;
    }

    const blocks: Block[] = [];

    values.forEach((value, index) => {
        blocks.push({ start: index, end: index, values: [value], level: value });

        while (blocks.length > 1) {
            const last = blocks[blocks.length - 1];
            const previous = blocks[blocks.length - 2];
            if (previous.level <= last.level) {
                break;
            }

            const merged = [...previous.values, ...last.values];
            blocks.splice(blocks.length - 2, 2, {
                start: previous.start,
                end: last.end,
                values: merged,
                level: median(merged),
            });
        }
    });

    const result = Array.from({ length: values.length }, () => 0);
    for (const block of blocks) {
        for (let index = block.start; index <= block.end; index += 1) {
            result[index] = block.level;
        }
    }

    return result;
}

/**
 * Place one column so each card's center is as close as possible to its
 * desired centerline while keeping the cards in order and at least ROW_GAP
 * apart. Working with centers keeps ports on shared rows, which is what makes
 * orthogonal links straight instead of stepped.
 */
function place_on_centerlines(
    ids: string[],
    desired_centers: number[],
    nodes_by_id: Map<string, PipelineNode>,
    tops: Map<string, number>,
): void {
    const heights = ids.map((id) => nodes_by_id.get(id)!.card_height);
    const offsets: number[] = [0];

    for (let index = 1; index < ids.length; index += 1) {
        const gap = (heights[index - 1] + heights[index]) / 2 + ROW_GAP;
        offsets.push(offsets[index - 1] + gap);
    }

    const targets = desired_centers.map((center, index) => center - offsets[index]);
    const fitted = isotonic_regression(targets);

    ids.forEach((id, index) => {
        tops.set(id, fitted[index] + offsets[index] - heights[index] / 2);
    });
}

function connected_components(nodes: PipelineNode[], edges: Edge[]): Component[] {
    const nodes_by_id = new Map(nodes.map((node) => [node.id, node]));
    const neighbours = new Map<string, string[]>(nodes.map((node) => [node.id, []]));

    for (const edge of edges) {
        if (!nodes_by_id.has(edge.from) || !nodes_by_id.has(edge.to)) {
            continue;
        }

        neighbours.get(edge.from)!.push(edge.to);
        neighbours.get(edge.to)!.push(edge.from);
    }

    const visited = new Set<string>();
    const components: Component[] = [];

    for (const node of nodes) {
        if (visited.has(node.id)) {
            continue;
        }

        const ids: string[] = [];
        const stack = [node.id];
        visited.add(node.id);

        while (stack.length > 0) {
            const id = stack.pop()!;
            ids.push(id);

            for (const neighbour of neighbours.get(id) ?? []) {
                if (!visited.has(neighbour)) {
                    visited.add(neighbour);
                    stack.push(neighbour);
                }
            }
        }

        const id_set = new Set(ids);
        components.push({
            nodes: ids.map((id) => nodes_by_id.get(id)!),
            edges: edges.filter((edge) => id_set.has(edge.from) && id_set.has(edge.to)),
        });
    }

    return components;
}

/**
 * Lay out one weakly connected group as left-to-right columns by link depth.
 * The order inside each column is refined with alternating upstream and
 * downstream sweeps, so links to the rest of the graph are taken into account
 * instead of relying on the object's old position alone. A second set of
 * sweeps then moves cards onto shared port centerlines, which keeps orthogonal
 * links straight for as far as the graph allows.
 */
function layout_component(nodes: PipelineNode[], edges: Edge[]): ComponentLayout {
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

    const ordered_nodes = [...nodes].sort(
        (left, right) =>
            left.position.y - right.position.y ||
            left.position.x - right.position.x ||
            left.id.localeCompare(right.id),
    );

    const order = new Map<number, string[]>();
    for (const node of ordered_nodes) {
        const layer = visited.has(node.id) ? (layers.get(node.id) ?? 0) : 0;
        const column = order.get(layer) ?? [];
        column.push(node.id);
        order.set(layer, column);
    }

    const layer_numbers = [...order.keys()].sort((left, right) => left - right);

    if (layer_numbers.length > 0) {
        const row_index = new Map<string, number>();
        const refresh_rows = (layer: number): void => {
            (order.get(layer) ?? []).forEach((id, index) => row_index.set(id, index));
        };

        for (const layer of layer_numbers) {
            refresh_rows(layer);
        }

        const sort_layer = (layer: number, neighbours: Map<string, string[]>): void => {
            const ids = order.get(layer)!;

            const key = (id: string): number => {
                const positions = (neighbours.get(id) ?? [])
                    .map((neighbour) => row_index.get(neighbour))
                    .filter((position): position is number => position !== undefined);

                if (positions.length === 0) {
                    return row_index.get(id) ?? 0;
                }

                return median(positions);
            };

            ids.sort(
                (left, right) =>
                    key(left) - key(right) ||
                    (row_index.get(left) ?? 0) - (row_index.get(right) ?? 0) ||
                    left.localeCompare(right),
            );
            refresh_rows(layer);
        };

        for (let sweep = 0; sweep < CROSSING_SWEEPS; sweep += 1) {
            for (const layer of layer_numbers) {
                if (layer > 0) {
                    sort_layer(layer, incoming);
                }
            }
            for (const layer of [...layer_numbers].reverse()) {
                if (layer < layer_numbers[layer_numbers.length - 1]) {
                    sort_layer(layer, outgoing);
                }
            }
        }
    }

    const positions = new Map<string, NodePosition>();
    const tops = new Map<string, number>();
    const tallest_column = Math.max(
        ...layer_numbers.map((layer) =>
            column_height(order.get(layer)!.map((id) => nodes_by_id.get(id)!)),
        ),
    );

    for (const layer of layer_numbers) {
        const ids = order.get(layer)!;
        const height = column_height(ids.map((id) => nodes_by_id.get(id)!));
        const top = (tallest_column - height) / 2;
        const x = layer * (PIPELINE_NODE_WIDTH + COLUMN_GAP);
        let y = top;

        for (const id of ids) {
            positions.set(id, { x, y });
            tops.set(id, y);
            y += nodes_by_id.get(id)!.card_height + ROW_GAP;
        }
    }

    // Alternate upstream and downstream sweeps so every column drifts towards
    // the centerlines of the neighbours it is actually connected to. Single
    // links then share an exact row, and merges settle on the median row.
    if (layer_numbers.length > 0) {
        for (let sweep = 0; sweep < CROSSING_SWEEPS; sweep += 1) {
            const left_to_right = sweep % 2 === 0;
            const sweeps = left_to_right ? layer_numbers : [...layer_numbers].reverse();

            for (const layer of sweeps) {
                const ids = order.get(layer)!;
                const neighbours = left_to_right ? incoming : outgoing;

                const desired_centers = ids.map((id) => {
                    const centers = (neighbours.get(id) ?? [])
                        .map((neighbour) => {
                            const top = tops.get(neighbour);
                            const node = nodes_by_id.get(neighbour);
                            return top === undefined || !node
                                ? undefined
                                : top + node.card_height / 2;
                        })
                        .filter((center): center is number => center !== undefined);

                    if (centers.length === 0) {
                        return tops.get(id)! + nodes_by_id.get(id)!.card_height / 2;
                    }

                    return median(centers);
                });

                place_on_centerlines(ids, desired_centers, nodes_by_id, tops);
            }
        }
    }

    const min_top = Math.min(...nodes.map((node) => tops.get(node.id)!));
    const normalized = new Map<string, NodePosition>();
    let height = 0;

    for (const node of nodes) {
        const y = tops.get(node.id)! - min_top;
        const x = positions.get(node.id)!.x;
        normalized.set(node.id, { x, y });
        height = Math.max(height, y + node.card_height);
    }

    const layer_count = layer_numbers.length > 0 ? layer_numbers[layer_numbers.length - 1] + 1 : 0;

    return {
        positions: normalized,
        width: column_width(layer_count),
        height,
    };
}

function component_origin(component: Component): NodePosition {
    return {
        x: Math.min(...component.nodes.map((node) => node.position.x)),
        y: Math.min(...component.nodes.map((node) => node.position.y)),
    };
}

/**
 * Reflow every object while preserving the link structure. Each weakly
 * connected group keeps its own columns, groups are stacked in their previous
 * reading order, and objects with no links are placed in a separate grid
 * rather than being forced into the flow.
 */
export function tidy_layout(nodes: PipelineNode[], edges: Edge[]): PipelineNode[] {
    if (nodes.length === 0) {
        return nodes;
    }

    const components = connected_components(nodes, edges).sort((left, right) => {
        const left_origin = component_origin(left);
        const right_origin = component_origin(right);
        return left_origin.y - right_origin.y || left_origin.x - right_origin.x;
    });

    const linked = components.filter((component) => component.edges.length > 0);
    const isolated = components
        .filter((component) => component.edges.length === 0)
        .flatMap((component) => component.nodes)
        .sort(
            (left, right) =>
                left.position.y - right.position.y ||
                left.position.x - right.position.x ||
                left.id.localeCompare(right.id),
        );

    const min_x = Math.min(...nodes.map((node) => node.position.x));
    const min_y = Math.min(...nodes.map((node) => node.position.y));
    const origin = {
        x: Math.max(LAYOUT_MARGIN, min_x),
        y: Math.max(LAYOUT_MARGIN, min_y),
    };

    const positions = new Map<string, NodePosition>();
    let cursor_y = 0;

    for (const component of linked) {
        const layout = layout_component(component.nodes, component.edges);

        for (const node of component.nodes) {
            const position = layout.positions.get(node.id);
            if (!position) {
                continue;
            }

            positions.set(node.id, {
                x: origin.x + position.x,
                y: origin.y + cursor_y + position.y,
            });
        }

        cursor_y += layout.height + COMPONENT_GAP;
    }

    if (isolated.length > 0) {
        const columns = Math.min(ISOLATED_COLUMNS, isolated.length);
        const top = linked.length > 0 ? cursor_y : 0;
        const rows = Math.ceil(isolated.length / columns);
        let row_y = origin.y + top;

        for (let row = 0; row < rows; row += 1) {
            const row_nodes = isolated.slice(row * columns, (row + 1) * columns);

            row_nodes.forEach((node, column) => {
                positions.set(node.id, {
                    x: origin.x + column * (PIPELINE_NODE_WIDTH + COLUMN_GAP),
                    y: row_y,
                });
            });

            row_y += Math.max(...row_nodes.map((node) => node.card_height)) + ROW_GAP;
        }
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
