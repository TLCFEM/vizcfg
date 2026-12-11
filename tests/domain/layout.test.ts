import { describe, expect, it } from 'vitest';
import { tidy_layout } from '../../src/domain/layout';
import { make_edge, make_node, make_type } from '../support/factories';
import { PIPELINE_NODE_HEIGHT, PIPELINE_NODE_WIDTH } from '../../src/domain/graph';

const type = make_type();

function node(id: string, x = 0, y = 0) {
    return make_node(id, type, { x, y });
}

function center(current: { position: { y: number }; card_height: number }): number {
    return current.position.y + current.card_height / 2;
}

const tall_type = make_type({
    type: 'tall',
    required: [
        { name: 'one', type: 'string' },
        { name: 'two', type: 'string' },
        { name: 'three', type: 'string' },
        { name: 'four', type: 'string' },
        { name: 'five', type: 'string' },
        { name: 'six', type: 'string' },
        { name: 'seven', type: 'string' },
        { name: 'eight', type: 'string' },
    ],
});

describe('tidy_layout', () => {
    it('returns an empty graph unchanged', () => {
        expect(tidy_layout([], [])).toEqual([]);
    });

    it('ignores links whose endpoints are missing', () => {
        const placed = tidy_layout(
            [node('a'), node('b')],
            [make_edge('a', 'missing'), make_edge('missing', 'b')],
        );

        expect(placed.map((current) => current.id).sort()).toEqual(['a', 'b']);
        expect(placed.every((current) => Number.isFinite(current.position.x))).toBe(true);
        expect(placed.every((current) => Number.isFinite(current.position.y))).toBe(true);
    });

    it('places an isolated node inside the layout margin', () => {
        const [placed] = tidy_layout([node('a', 0, 0)], []);

        expect(placed.position).toEqual({ x: 44, y: 44 });
    });

    it('lays a chain out in left-to-right columns', () => {
        const nodes = [node('a', 500, 500), node('b', 0, 0), node('c', 900, 900)];
        const edges = [make_edge('a', 'b'), make_edge('b', 'c')];
        const placed = tidy_layout(nodes, edges);
        const by_id = new Map(placed.map((current) => [current.id, current]));

        expect(by_id.get('a')!.position.x).toBeLessThan(by_id.get('b')!.position.x);
        expect(by_id.get('b')!.position.x).toBeLessThan(by_id.get('c')!.position.x);
        expect(by_id.get('a')!.position.y).toBe(by_id.get('b')!.position.y);
        expect(by_id.get('b')!.position.y).toBe(by_id.get('c')!.position.y);
    });

    it('uses one column per dependency depth', () => {
        const nodes = [node('a'), node('b'), node('c'), node('d')];
        const edges = [
            make_edge('a', 'b'),
            make_edge('a', 'c'),
            make_edge('b', 'd'),
            make_edge('c', 'd'),
        ];
        const placed = tidy_layout(nodes, edges);
        const by_id = new Map(placed.map((current) => [current.id, current]));

        expect(by_id.get('b')!.position.x).toBe(by_id.get('c')!.position.x);
        expect(by_id.get('a')!.position.x).toBeLessThan(by_id.get('b')!.position.x);
        expect(by_id.get('d')!.position.x).toBeGreaterThan(by_id.get('b')!.position.x);
    });

    it('stacks weakly connected components without overlapping', () => {
        const nodes = [
            node('a1', 0, 0),
            node('a2', 300, 0),
            node('b1', 0, 400),
            node('b2', 300, 400),
        ];
        const edges = [make_edge('a1', 'a2'), make_edge('b1', 'b2')];
        const placed = tidy_layout(nodes, edges);
        const by_id = new Map(placed.map((current) => [current.id, current]));

        expect(by_id.get('a1')!.position.y).toBe(by_id.get('a2')!.position.y);
        expect(by_id.get('b1')!.position.y).toBe(by_id.get('b2')!.position.y);
        expect(by_id.get('b1')!.position.y).toBeGreaterThanOrEqual(
            by_id.get('a1')!.position.y + PIPELINE_NODE_HEIGHT,
        );
    });

    it('puts isolated nodes in a separate grid', () => {
        const nodes = Array.from({ length: 5 }, (_, index) => node(`n${index}`));
        const placed = tidy_layout(nodes, []);
        const xs = new Set(placed.map((current) => current.position.x));

        expect(xs.size).toBe(4);
        expect(placed.map((current) => current.id)).toEqual(['n0', 'n1', 'n2', 'n3', 'n4']);
        expect(placed[4].position.x).toBe(placed[0].position.x);
        expect(placed[4].position.y).toBeGreaterThan(placed[0].position.y);
    });

    it('keeps linked clusters apart from the isolated grid', () => {
        const nodes = [node('a', 0, 0), node('b', 300, 0), node('solo', 0, 400)];
        const edges = [make_edge('a', 'b')];
        const placed = tidy_layout(nodes, edges);
        const by_id = new Map(placed.map((current) => [current.id, current]));

        expect(by_id.get('solo')!.position.y).toBeGreaterThan(by_id.get('a')!.position.y);
    });

    it('keeps every node and does not mutate the input positions', () => {
        const nodes = [node('a', 10, 20), node('b', 30, 40)];
        const original = nodes.map((current) => ({ ...current.position }));
        const placed = tidy_layout(nodes, [make_edge('a', 'b')]);

        expect(placed).toHaveLength(2);
        expect(placed.map((current) => current.id).sort()).toEqual(['a', 'b']);
        expect(nodes.map((current) => current.position)).toEqual(original);
    });

    it('rounds positions to whole pixels', () => {
        const placed = tidy_layout(
            [node('a', 10.4, 20.6), node('b', 300.2, 40.8)],
            [make_edge('a', 'b')],
        );

        for (const current of placed) {
            expect(Number.isInteger(current.position.x)).toBe(true);
            expect(Number.isInteger(current.position.y)).toBe(true);
        }
    });

    it('keeps columns at least one card wide', () => {
        const placed = tidy_layout([node('a', 0, 0), node('b', 10, 0)], [make_edge('a', 'b')]);
        const by_id = new Map(placed.map((current) => [current.id, current]));

        expect(by_id.get('b')!.position.x - by_id.get('a')!.position.x).toBeGreaterThanOrEqual(
            PIPELINE_NODE_WIDTH,
        );
    });

    it('aligns a single downstream card with its upstream centerline', () => {
        const nodes = [
            node('s', 0, 0),
            node('m1', 300, 0),
            node('m2', 300, 200),
            node('t', 600, 0),
        ];
        const placed = tidy_layout(nodes, [
            make_edge('s', 'm1'),
            make_edge('s', 'm2'),
            make_edge('m1', 't'),
        ]);
        const by_id = new Map(placed.map((current) => [current.id, current]));

        expect(center(by_id.get('m1')!)).toBe(center(by_id.get('t')!));
        expect(by_id.get('m1')!.position.x).toBeLessThan(by_id.get('t')!.position.x);
    });

    it('aligns centerlines even when the linked cards have different heights', () => {
        const nodes = [
            node('s', 0, 0),
            make_node('m1', tall_type, { x: 300, y: 0 }),
            node('m2', 300, 200),
            node('t', 600, 0),
        ];
        const placed = tidy_layout(nodes, [
            make_edge('s', 'm1'),
            make_edge('s', 'm2'),
            make_edge('m1', 't'),
        ]);
        const by_id = new Map(placed.map((current) => [current.id, current]));

        expect(by_id.get('m1')!.card_height).not.toBe(by_id.get('t')!.card_height);
        expect(center(by_id.get('m1')!)).toBe(center(by_id.get('t')!));
    });

    it('keeps links inside one column vertical', () => {
        const placed = tidy_layout(
            [node('a'), node('b')],
            [make_edge('a', 'b'), make_edge('b', 'a')],
        );

        expect(placed[0].position.x).toBe(placed[1].position.x);
        expect(placed[0].position.y).not.toBe(placed[1].position.y);
    });
});
