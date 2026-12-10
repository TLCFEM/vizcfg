import { ObjectType, type ObjectTypeSchema } from '../domain/object-type';
import { PipelineNode, type NodePosition } from '../domain/node';
import type { Edge } from '../domain/graph';

export function make_type(overrides: Partial<ObjectTypeSchema> = {}): ObjectType {
    return new ObjectType({
        type: 'test',
        name: 'Test',
        description: 'A test object.',
        inputs: { min: 0, max: 1 },
        outputs: { min: 0, max: 1 },
        ...overrides,
    });
}

export function make_node(
    id: string,
    object_type: ObjectType,
    position: NodePosition = { x: 0, y: 0 },
    properties: Record<string, unknown> = {},
): PipelineNode {
    return new PipelineNode(id, object_type, id, position, properties);
}

export function make_edge(from: string, to: string): Edge {
    return { id: `${from}->${to}`, from, to };
}

export function make_edge_list(pairs: Array<[string, string]>): Edge[] {
    return pairs.map(([from, to]) => make_edge(from, to));
}
