import { describe, expect, it } from 'vitest';
import {
    PIPELINE_NODE_HEIGHT,
    PIPELINE_NODE_WIDTH,
    auto_connect,
    deduplicate_edges,
    distance,
    edge_id,
    edge_midpoint,
    edge_path,
    endpoint_slot_count,
    find_cycles,
    input_port,
    input_port_at,
    make_room_for_node,
    node_obstacle,
    output_port,
    output_port_at,
    path_exists,
    port_slot,
    remove_node_and_reconnect,
    resolve_edge_ports,
    topological_order,
    validate_connection,
    type EdgeObstacle,
    type Point,
} from '../../src/domain/graph';
import { make_edge, make_node, make_type } from '../support/factories';

const source_type = make_type({
    type: 'source',
    inputs: { min: 0, max: 0 },
    outputs: { min: 0, max: 1 },
});

const sink_type = make_type({
    type: 'sink',
    inputs: { min: 0, max: 1 },
    outputs: { min: 0, max: 0 },
});

const map_type = make_type({
    type: 'map',
    inputs: { min: 1, max: 1 },
    outputs: { min: 1, max: 1 },
});

const join_type = make_type({
    type: 'join',
    inputs: { min: 2, max: 2 },
    outputs: { min: 1, max: 1 },
});

const split_type = make_type({
    type: 'split',
    inputs: { min: 1, max: 1 },
    outputs: { min: 1, max: 2 },
});

function node(id: string, type = map_type, x = 0, y = 0): ReturnType<typeof make_node> {
    return make_node(id, type, { x, y });
}

describe('edge identity', () => {
    it('builds stable ids from both endpoints', () => {
        expect(edge_id('a', 'b')).toBe('a->b');
    });
});

describe('ports and slots', () => {
    it('places the default ports at the vertical centre', () => {
        const current = node('n', map_type, 10, 20);

        expect(input_port(current)).toEqual({ x: 10, y: 20 + PIPELINE_NODE_HEIGHT / 2 });
        expect(output_port(current)).toEqual({
            x: 10 + PIPELINE_NODE_WIDTH,
            y: 20 + PIPELINE_NODE_HEIGHT / 2,
        });
    });

    it('places ports at explicit slots', () => {
        const current = node('n', map_type, 0, 0);

        expect(input_port_at(current, 0)).toEqual({ x: 0, y: 0 });
        expect(output_port_at(current, 1)).toEqual({
            x: PIPELINE_NODE_WIDTH,
            y: PIPELINE_NODE_HEIGHT,
        });
    });

    it('follows the grown height of a card with many parameters', () => {
        const tall_type = make_type({
            required: Array.from({ length: 8 }, (_, index) => ({
                name: `field_${index}`,
                type: 'text' as const,
            })),
        });
        const current = make_node(
            'tall',
            tall_type,
            { x: 0, y: 0 },
            Object.fromEntries(
                Array.from({ length: 8 }, (_, index) => [`field_${index}`, `value ${index}`]),
            ),
        );

        expect(current.card_height).toBeGreaterThan(PIPELINE_NODE_HEIGHT);
        expect(input_port(current)).toEqual({ x: 0, y: current.card_height / 2 });
        expect(output_port(current)).toEqual({
            x: PIPELINE_NODE_WIDTH,
            y: current.card_height / 2,
        });
    });

    it('spreads slots evenly with the centre reserved for a single link', () => {
        expect(port_slot(0, 1)).toBe(0.5);
        expect(port_slot(0, 2)).toBeCloseTo(1 / 3);
        expect(port_slot(1, 2)).toBeCloseTo(2 / 3);
        expect(port_slot(0, 3)).toBeCloseTo(0.25);
        expect(port_slot(2, 3)).toBeCloseTo(0.75);
    });

    it('draws at least the declared capacity', () => {
        expect(endpoint_slot_count(0, 3)).toBe(3);
        expect(endpoint_slot_count(2, 3)).toBe(3);
        expect(endpoint_slot_count(5, 3)).toBe(5);
    });
});

describe('resolve_edge_ports', () => {
    it('keeps a single link on the centre of both objects', () => {
        const from = node('from', map_type, 0, 0);
        const to = node('to', map_type, 400, 0);
        const ports = resolve_edge_ports([make_edge('from', 'to')], [from, to]);

        expect(ports.get('from->to')).toEqual({
            from: { x: PIPELINE_NODE_WIDTH, y: PIPELINE_NODE_HEIGHT / 2 },
            to: { x: 400, y: PIPELINE_NODE_HEIGHT / 2 },
        });
    });

    it('uses the declared capacity even before every slot is linked', () => {
        const from = node('from', split_type, 0, 0);
        const to = node('to', map_type, 400, 0);
        const ports = resolve_edge_ports([make_edge('from', 'to')], [from, to]);

        expect(ports.get('from->to')?.from.y).toBeCloseTo(PIPELINE_NODE_HEIGHT / 3);
    });

    it('sorts fan-out slots by the vertical position of the targets', () => {
        const from = node('from', split_type, 0, 0);
        const upper = node('upper', map_type, 400, 0);
        const lower = node('lower', map_type, 400, 300);
        const edges = [make_edge('from', 'lower'), make_edge('from', 'upper')];
        const ports = resolve_edge_ports(edges, [from, lower, upper]);

        expect(ports.get('from->upper')?.from.y).toBeCloseTo(PIPELINE_NODE_HEIGHT / 3);
        expect(ports.get('from->lower')?.from.y).toBeCloseTo((PIPELINE_NODE_HEIGHT * 2) / 3);
    });

    it('sorts fan-in slots by the vertical position of the sources', () => {
        const upper = node('upper', map_type, 0, 0);
        const lower = node('lower', map_type, 0, 300);
        const to = node('to', join_type, 500, 100);
        const edges = [make_edge('lower', 'to'), make_edge('upper', 'to')];
        const ports = resolve_edge_ports(edges, [lower, upper, to]);

        expect(ports.get('upper->to')?.to.y).toBeCloseTo(100 + PIPELINE_NODE_HEIGHT / 3);
        expect(ports.get('lower->to')?.to.y).toBeCloseTo(100 + (PIPELINE_NODE_HEIGHT * 2) / 3);
    });

    it('breaks ties by x position and then edge id', () => {
        const from = node('from', split_type, 0, 0);
        const first = node('first', map_type, 400, 0);
        const second = node('second', map_type, 500, 0);
        const ports = resolve_edge_ports(
            [make_edge('from', 'second'), make_edge('from', 'first')],
            [from, second, first],
        );

        expect(ports.get('from->first')?.from.y).toBeCloseTo(PIPELINE_NODE_HEIGHT / 3);
        expect(ports.get('from->second')?.from.y).toBeCloseTo((PIPELINE_NODE_HEIGHT * 2) / 3);
    });

    it('skips links whose endpoints are not on the canvas', () => {
        const from = node('from', map_type, 0, 0);
        const ports = resolve_edge_ports([make_edge('from', 'missing')], [from]);

        expect(ports.has('from->missing')).toBe(false);
    });
});

describe('validate_connection', () => {
    const start = node('start', source_type, 0, 0);
    const middle = node('middle', map_type, 300, 0);
    const end = node('end', sink_type, 600, 0);

    it('accepts a compatible link', () => {
        expect(validate_connection([start, middle], [], 'start', 'middle')).toEqual({
            ok: true,
            reason: '',
        });
    });

    it('requires both objects', () => {
        expect(validate_connection([start], [], 'start', 'missing')).toEqual({
            ok: false,
            reason: 'Both objects must exist on the canvas.',
        });
    });

    it('rejects self links', () => {
        expect(validate_connection([middle], [], 'middle', 'middle')).toEqual({
            ok: false,
            reason: 'An object cannot link to itself.',
        });
    });

    it('rejects objects without the required socket', () => {
        expect(validate_connection([start, end], [], 'end', 'start')).toEqual({
            ok: false,
            reason: 'end has no output port.',
        });
        expect(validate_connection([start, middle], [], 'middle', 'start')).toEqual({
            ok: false,
            reason: 'start has no input port.',
        });
    });

    it('rejects an input excluded by the target precondition', () => {
        const blocked = node(
            'blocked',
            make_type({
                type: 'blocked',
                precondition: ['*', '~source'],
                postcondition: ['*'],
            }),
            300,
        );

        expect(validate_connection([start, blocked], [], 'start', 'blocked')).toEqual({
            ok: false,
            reason: 'blocked does not accept input from start.',
        });
    });

    it('rejects an output excluded by the source postcondition', () => {
        const restricted = node(
            'restricted',
            make_type({
                type: 'restricted',
                precondition: ['*'],
                postcondition: ['*', '~sink'],
            }),
            0,
        );

        expect(validate_connection([restricted, end], [], 'restricted', 'end')).toEqual({
            ok: false,
            reason: 'restricted does not emit output to end.',
        });
    });

    it('accepts links outside a wildcard exclusion', () => {
        const blocked = node(
            'blocked',
            make_type({
                type: 'blocked',
                precondition: ['*', '~source'],
                postcondition: ['*'],
            }),
            300,
        );
        const other = node('other', map_type, 0, 200);

        expect(validate_connection([other, blocked], [], 'other', 'blocked')).toEqual({
            ok: true,
            reason: '',
        });
    });

    it('rejects duplicate links', () => {
        const edges = [make_edge('start', 'middle')];

        expect(validate_connection([start, middle], edges, 'start', 'middle')).toEqual({
            ok: false,
            reason: 'These objects are already linked.',
        });
    });

    it('rejects links beyond the output capacity', () => {
        const other = node('other', map_type, 300, 300);
        const edges = [make_edge('start', 'middle'), make_edge('start', 'other')];

        expect(validate_connection([start, middle, other], edges, 'start', 'middle')).toEqual({
            ok: false,
            reason: 'These objects are already linked.',
        });

        const third = node('third', map_type, 300, 600);
        expect(validate_connection([start, middle, other, third], edges, 'start', 'third')).toEqual(
            {
                ok: false,
                reason: 'start already uses all 1 output slot.',
            },
        );
    });

    it('rejects links beyond the input capacity', () => {
        const a = node('a', map_type, 0, 0);
        const b = node('b', map_type, 0, 300);
        const target = node('target', join_type, 600, 0);
        const edges = [make_edge('a', 'target'), make_edge('b', 'target')];

        expect(validate_connection([a, b, target], edges, 'start', 'target')).toEqual({
            ok: false,
            reason: 'Both objects must exist on the canvas.',
        });

        const c = node('c', map_type, 0, 600);
        expect(validate_connection([a, b, c, target], edges, 'c', 'target')).toEqual({
            ok: false,
            reason: 'target already uses all 2 input slots.',
        });
    });

    it('rejects links that already connect indirectly', () => {
        const hub = node('hub', split_type, 0, 0);
        const bridge = node('bridge', map_type, 300, 0);
        const target = node('target', join_type, 600, 0);
        const edges = [make_edge('hub', 'bridge'), make_edge('bridge', 'target')];

        expect(validate_connection([hub, bridge, target], edges, 'hub', 'target')).toEqual({
            ok: false,
            reason: 'These objects are already connected through the graph.',
        });
    });

    it('rejects links that would create a cycle', () => {
        const first = node('first', map_type, 0, 0);
        const second = node('second', map_type, 300, 0);
        const edges = [make_edge('first', 'second')];

        expect(validate_connection([first, second], edges, 'second', 'first')).toEqual({
            ok: false,
            reason: 'That link would create a cycle.',
        });
    });

    it('allows cycles when acyclic graphs are not required', () => {
        const first = node('first', map_type, 0, 0);
        const second = node('second', map_type, 300, 0);
        const edges = [make_edge('first', 'second')];

        expect(
            validate_connection([first, second], edges, 'second', 'first', {
                enforce_acyclic: false,
            }),
        ).toEqual({ ok: true, reason: '' });
    });
});

describe('find_cycles', () => {
    it('returns no cycles for a directed acyclic graph', () => {
        const cycles = find_cycles([make_edge('a', 'b'), make_edge('b', 'c'), make_edge('a', 'c')]);

        expect(cycles.nodes.size).toBe(0);
        expect(cycles.edges.size).toBe(0);
    });

    it('marks every edge and node that participates in a loop', () => {
        const edges = [make_edge('a', 'b'), make_edge('b', 'c'), make_edge('c', 'a')];
        const cycles = find_cycles(edges);

        expect([...cycles.nodes].sort()).toEqual(['a', 'b', 'c']);
        expect([...cycles.edges].sort()).toEqual(edges.map((edge) => edge.id).sort());
    });

    it('does not mark edges that merely lead into or out of a loop', () => {
        const loop = [make_edge('a', 'b'), make_edge('b', 'a')];
        const edges = [make_edge('start', 'a'), ...loop, make_edge('b', 'end')];
        const cycles = find_cycles(edges);

        expect([...cycles.nodes].sort()).toEqual(['a', 'b']);
        expect([...cycles.edges].sort()).toEqual(loop.map((edge) => edge.id).sort());
    });

    it('treats self links as cycles', () => {
        const cycles = find_cycles([make_edge('a', 'a')]);

        expect([...cycles.nodes]).toEqual(['a']);
        expect([...cycles.edges]).toEqual(['a->a']);
    });
});

describe('path_exists and deduplication', () => {
    const edges = [make_edge('a', 'b'), make_edge('b', 'c')];

    it('finds direct and transitive paths', () => {
        expect(path_exists(edges, 'a', 'b')).toBe(true);
        expect(path_exists(edges, 'a', 'c')).toBe(true);
        expect(path_exists(edges, 'b', 'a')).toBe(false);
        expect(path_exists(edges, 'c', 'd')).toBe(false);
    });

    it('treats a node as reachable from itself', () => {
        expect(path_exists([], 'a', 'a')).toBe(true);
    });

    it('keeps the first edge for each id', () => {
        const duplicate = { ...make_edge('a', 'b'), id: 'a->b' };
        const other = { ...make_edge('a', 'b'), id: 'other' };
        const result = deduplicate_edges([duplicate, other, duplicate]);

        expect(result).toEqual([duplicate, other]);
    });
});

describe('auto_connect', () => {
    it('inserts a new object between its nearest neighbours', () => {
        const start = node('start', source_type, 0, 0);
        const end = node('end', sink_type, 600, 0);
        const middle = node('middle', map_type, 300, 0);
        const edges = [make_edge('start', 'end')];

        const result = auto_connect([start, end, middle], edges, 'middle');

        expect(result.map((edge) => edge.id)).toEqual(['start->middle', 'middle->end']);
    });

    it('branches from a source with a free output slot instead of splitting its link', () => {
        const branch_type = make_type({
            type: 'branch',
            inputs: { min: 0, max: 0 },
            outputs: { min: 0, max: 2 },
        });
        const start = node('start', branch_type, 0, 0);
        const end = node('end', sink_type, 600, 0);
        const added = node('added', map_type, 300, 0);
        const edges = [make_edge('start', 'end')];

        const result = auto_connect([start, end, added], edges, 'added');

        expect(result.map((edge) => edge.id)).toEqual(['start->end', 'start->added']);
    });

    it('branches from the link source even when the drop is far from it', () => {
        const branch_type = make_type({
            type: 'branch',
            inputs: { min: 0, max: 0 },
            outputs: { min: 0, max: 2 },
        });
        const start = node('start', branch_type, 0, 0);
        const end = node('end', sink_type, 1200, 0);
        const added = node('added', map_type, 550, 0);
        const edges = [make_edge('start', 'end')];

        const result = auto_connect([start, end, added], edges, 'added');

        expect(result.map((edge) => edge.id)).toEqual(['start->end', 'start->added']);
    });

    it('keeps an existing direct link when the target also has a free slot', () => {
        const branch_type = make_type({
            type: 'branch',
            inputs: { min: 0, max: 0 },
            outputs: { min: 0, max: 2 },
        });
        const start = node('start', branch_type, 0, 0);
        const end = node('end', join_type, 600, 0);
        const added = node('added', map_type, 300, 0);
        const edges = [make_edge('start', 'end')];

        const result = auto_connect([start, end, added], edges, 'added');

        expect(result.map((edge) => edge.id)).toEqual(['start->end', 'start->added']);
    });

    it('splits a link even when its endpoints are outside the snap radius', () => {
        const start = node('start', source_type, 0, 0);
        const end = node('end', sink_type, 3000, 0);
        const middle = node('middle', map_type, 1500, 0);
        const edges = [make_edge('start', 'end')];

        const result = auto_connect([start, end, middle], edges, 'middle');

        expect(result.map((edge) => edge.id)).toEqual(['start->middle', 'middle->end']);
    });

    it('picks the nearest upstream object', () => {
        const upper = node('upper', source_type, 0, 0);
        const lower = node('lower', source_type, 0, 200);
        const middle = node('middle', map_type, 300, 200);

        const result = auto_connect([upper, lower, middle], [], 'middle');

        expect(result.map((edge) => edge.id)).toEqual(['lower->middle']);
    });

    it('does not link beyond the snap radius', () => {
        const start = node('start', source_type, 0, 0);
        const far = node('far', map_type, 2000, 0);

        expect(auto_connect([start, far], [], 'far')).toEqual([]);
    });

    it('lets a source connect only downstream and a sink only upstream', () => {
        const start = node('start', source_type, 0, 0);
        const middle = node('middle', map_type, 300, 0);
        const end = node('end', sink_type, 600, 0);

        const with_sink = auto_connect([start, middle, end], [], 'end');
        expect(with_sink.map((edge) => edge.id)).toEqual(['middle->end']);

        expect(auto_connect([start, middle], [], 'start').map((edge) => edge.id)).toEqual([
            'start->middle',
        ]);

        const close_end = node('close_end', sink_type, 400, 0);
        expect(auto_connect([start, close_end], [], 'start').map((edge) => edge.id)).toEqual([
            'start->close_end',
        ]);
    });

    it('does not attach a sink or source dropped beyond the snap radius', () => {
        const source = node('source', source_type, 0, 0);
        const far_sink = node('far_sink', sink_type, 2000, 0);

        expect(auto_connect([source, far_sink], [], 'far_sink')).toEqual([]);

        const sink = node('sink', sink_type, 0, 0);
        const far_source = node('far_source', source_type, 2000, 0);

        expect(auto_connect([sink, far_source], [], 'far_source')).toEqual([]);
    });

    it('splits a full output slot to insert the new object', () => {
        const split = node(
            'split',
            make_type({
                type: 'wide',
                inputs: { min: 1, max: 1 },
                outputs: { min: 0, max: 2 },
            }),
            0,
            0,
        );
        const first = node('first', map_type, 600, 1000);
        const second = node('second', map_type, 600, 1200);
        const added = node('added', map_type, 300, 0);
        const edges = [make_edge('split', 'first'), make_edge('split', 'second')];

        const result = auto_connect([split, first, second, added], edges, 'added');

        expect(result.map((edge) => edge.id)).toEqual([
            'split->second',
            'split->added',
            'added->first',
        ]);
        expect(result.filter((edge) => edge.from === 'split')).toHaveLength(2);
    });

    it('skips a full upstream when adding a sink', () => {
        const split = node(
            'split',
            make_type({
                type: 'wide',
                inputs: { min: 1, max: 1 },
                outputs: { min: 0, max: 2 },
            }),
            0,
            0,
        );
        const first = node('first', sink_type, 600, 200);
        const second = node('second', sink_type, 600, -200);
        const free = node('free', source_type, 0, 200);
        const added = node('added', sink_type, 300, 0);
        const edges = [make_edge('split', 'first'), make_edge('split', 'second')];

        const result = auto_connect([split, first, second, free, added], edges, 'added');

        expect(result.map((edge) => edge.id)).toEqual([
            'split->first',
            'split->second',
            'free->added',
        ]);
    });

    it('splits a full input slot to insert the new object', () => {
        const upper = node('upper', source_type, 0, -100);
        const lower = node('lower', source_type, 0, 100);
        const free = node('free', source_type, 0, 0);
        const join = node('join', join_type, 600, 0);
        const added = node('added', map_type, 300, 0);
        const edges = [make_edge('upper', 'join'), make_edge('lower', 'join')];

        const result = auto_connect([upper, lower, free, join, added], edges, 'added');

        expect(result.map((edge) => edge.id)).toEqual([
            'upper->join',
            'lower->added',
            'added->join',
        ]);
        expect(result.filter((edge) => edge.to === 'join')).toHaveLength(2);
    });

    it('skips a full downstream when adding a source', () => {
        const upper = node('upper', source_type, 0, -100);
        const lower = node('lower', source_type, 0, 100);
        const free = node('free', map_type, 600, 200);
        const join = node('join', join_type, 600, 0);
        const added = node('added', source_type, 300, 0);
        const edges = [make_edge('upper', 'join'), make_edge('lower', 'join')];

        const result = auto_connect([upper, lower, free, join, added], edges, 'added');

        expect(result.map((edge) => edge.id)).toEqual([
            'upper->join',
            'lower->join',
            'added->free',
        ]);
    });

    it('fills a free target slot before replacing an existing link', () => {
        const first = node('first', source_type, 0, -100);
        const join = node('join', join_type, 600, 0);
        const added = node('added', source_type, 300, 0);
        const edges = [make_edge('first', 'join')];

        const result = auto_connect([first, join, added], edges, 'added');

        expect(result.map((edge) => edge.id)).toEqual(['first->join', 'added->join']);
    });

    it('replaces an existing link when the target is full', () => {
        const old = node('old', source_type, 0, 0);
        const sink = node('sink', sink_type, 600, 0);
        const added = node('added', source_type, 300, 0);
        const edges = [make_edge('old', 'sink')];

        const result = auto_connect([old, sink, added], edges, 'added');

        expect(result.map((edge) => edge.id)).toEqual(['added->sink']);
    });

    it('never replaces a link for a source dropped far from it', () => {
        const old = node('old', source_type, 0, 0);
        const sink = node('sink', sink_type, 600, 0);
        const far = node('far', source_type, 3000, 0);
        const edges = [make_edge('old', 'sink')];

        expect(auto_connect([old, sink, far], edges, 'far')).toEqual(edges);
    });

    it('stays isolated when a source is dropped far from every object', () => {
        const sink = node('sink', sink_type, 600, 0);
        const far = node('far', source_type, 3000, 0);

        expect(auto_connect([sink, far], [], 'far')).toEqual([]);
    });

    it('prefers a compatible link over a nearer incompatible one', () => {
        const blocked_type = make_type({
            type: 'blocked',
            inputs: { min: 0, max: 0 },
            outputs: { min: 0, max: 1 },
        });
        const allowed_type = make_type({
            type: 'allowed',
            inputs: { min: 0, max: 0 },
            outputs: { min: 0, max: 1 },
        });
        const picky_type = make_type({
            type: 'picky',
            precondition: ['~blocked'],
            inputs: { min: 1, max: 1 },
            outputs: { min: 1, max: 1 },
        });
        const blocked = node('blocked', blocked_type, 0, 0);
        const first_target = node('first_target', sink_type, 600, 0);
        const allowed = node('allowed', allowed_type, 0, 200);
        const second_target = node('second_target', sink_type, 600, 200);
        const added = node('added', picky_type, 300, 0);
        const edges = [make_edge('blocked', 'first_target'), make_edge('allowed', 'second_target')];

        const result = auto_connect(
            [blocked, first_target, allowed, second_target, added],
            edges,
            'added',
        );

        expect(result.map((edge) => edge.id)).toContain('blocked->first_target');
        expect(result.map((edge) => edge.id)).toEqual([
            'blocked->first_target',
            'allowed->added',
            'added->second_target',
        ]);
    });

    it('replaces the incoming link nearest the drop on a full target', () => {
        const near = node('near', source_type, 100, 0);
        const far = node('far', source_type, 100, 1000);
        const join = node('join', join_type, 1200, 0);
        const added = node('added', source_type, 700, 0);
        const edges = [make_edge('near', 'join'), make_edge('far', 'join')];

        const result = auto_connect([near, far, join, added], edges, 'added');

        expect(result.map((edge) => edge.id)).toEqual(['far->join', 'added->join']);
    });

    it('leaves built-in nodes untouched', () => {
        const start = node('start', source_type, 0, 0);
        const builtin = make_node('builtin', make_type({ builtin: true }), { x: 300, y: 0 });

        expect(auto_connect([start, builtin], [], 'builtin')).toEqual([]);
    });

    it('returns the original edge list when the node is unknown', () => {
        const edges = [make_edge('a', 'b')];

        expect(auto_connect([], edges, 'missing')).toBe(edges);
    });

    it('does not duplicate an existing edge to the new node', () => {
        const start = node('start', source_type, 0, 0);
        const middle = node('middle', map_type, 300, 0);
        const edges = [make_edge('start', 'middle')];

        expect(auto_connect([start, middle], edges, 'middle')).toEqual(edges);
    });
});

describe('remove_node_and_reconnect', () => {
    const nodes = ['a', 'b', 'c', 'd', 'x', 'y'].map((id) => node(id));

    it('bridges incoming and outgoing links', () => {
        const edges = [make_edge('a', 'b'), make_edge('b', 'c')];

        expect(remove_node_and_reconnect(nodes, edges, 'b')).toEqual([make_edge('a', 'c')]);
    });

    it('keeps unrelated links and removes all incident links', () => {
        const edges = [
            make_edge('a', 'b'),
            make_edge('b', 'c'),
            make_edge('c', 'd'),
            make_edge('x', 'y'),
        ];

        expect(remove_node_and_reconnect(nodes, edges, 'b')).toEqual([
            make_edge('c', 'd'),
            make_edge('x', 'y'),
            make_edge('a', 'c'),
        ]);
    });

    it('does not duplicate an existing bridge', () => {
        const edges = [make_edge('a', 'b'), make_edge('b', 'c'), make_edge('a', 'c')];

        expect(remove_node_and_reconnect(nodes, edges, 'b')).toEqual([make_edge('a', 'c')]);
    });

    it('returns the same edges when the node has no links', () => {
        const edges = [make_edge('a', 'b')];

        expect(remove_node_and_reconnect(nodes, edges, 'isolated')).toEqual(edges);
    });
});

describe('automatic links follow the manual link rules', () => {
    /**
     * Every edge the graph creates must be a canonical link that respects the
     * same capacity, direction, and cycle rules users see when linking by hand.
     */
    function expect_sound_edges(
        nodes: ReturnType<typeof node>[],
        edges: ReturnType<typeof make_edge>[],
        options: { acyclic?: boolean } = {},
    ): void {
        const nodes_by_id = new Map(nodes.map((current) => [current.id, current]));
        const ids = new Set<string>();
        const input_counts = new Map<string, number>();
        const output_counts = new Map<string, number>();

        for (const edge of edges) {
            expect(edge.id).toBe(edge_id(edge.from, edge.to));
            expect(ids.has(edge.id)).toBe(false);
            ids.add(edge.id);

            const from = nodes_by_id.get(edge.from);
            const to = nodes_by_id.get(edge.to);
            expect(from?.accepts_output).toBe(true);
            expect(to?.accepts_input).toBe(true);
            expect(edge.from).not.toBe(edge.to);

            output_counts.set(edge.from, (output_counts.get(edge.from) ?? 0) + 1);
            input_counts.set(edge.to, (input_counts.get(edge.to) ?? 0) + 1);
        }

        for (const current of nodes) {
            expect(output_counts.get(current.id) ?? 0).toBeLessThanOrEqual(
                current.object_type.max_outputs,
            );
            expect(input_counts.get(current.id) ?? 0).toBeLessThanOrEqual(
                current.object_type.max_inputs,
            );
        }

        if (options.acyclic ?? true) {
            expect(find_cycles(edges).edges.size).toBe(0);
        }
    }

    it('does not close a cycle when acyclic graphs are required', () => {
        const a = node('a', map_type, 0, 0);
        const b = node('b', map_type, 600, 0);
        const around = node('around', map_type, 300, -2000);
        const added = node('added', map_type, 300, 250);
        const edges = [make_edge('b', 'around'), make_edge('around', 'a')];

        const result = auto_connect([a, b, around, added], edges, 'added');

        expect(result.map((edge) => edge.id)).toEqual(['b->around', 'around->a', 'a->added']);
        expect_sound_edges([a, b, around, added], result);
    });

    it('allows a closing link when feedback loops are enabled', () => {
        const a = node('a', map_type, 0, 0);
        const b = node('b', map_type, 600, 0);
        const around = node('around', map_type, 300, -2000);
        const added = node('added', map_type, 300, 250);
        const edges = [make_edge('b', 'around'), make_edge('around', 'a')];

        const result = auto_connect([a, b, around, added], edges, 'added', undefined, {
            enforce_acyclic: false,
        });

        expect(result.map((edge) => edge.id)).toEqual([
            'b->around',
            'around->a',
            'a->added',
            'added->b',
        ]);
        expect_sound_edges([a, b, around, added], result, { acyclic: false });
    });

    it('never links an object to itself in both directions', () => {
        const upstream = node('upstream', map_type, 0, 0);
        const added = node('added', map_type, 300, 0);

        const result = auto_connect([upstream, added], [], 'added');

        expect(result.map((edge) => edge.id)).toEqual(['upstream->added']);
        expect_sound_edges([upstream, added], result);
    });

    it('keeps every link sound when several neighbours compete for slots', () => {
        const fan_type = make_type({
            type: 'fan',
            inputs: { min: 0, max: 0 },
            outputs: { min: 0, max: 2 },
        });
        const source = node('source', fan_type, 0, 0);
        const first = node('first', map_type, 300, -100);
        const second = node('second', map_type, 300, 100);
        const added = node('added', map_type, 300, 250);
        const edges = [make_edge('source', 'first'), make_edge('source', 'second')];

        const result = auto_connect([source, first, second, added], edges, 'added');

        expect_sound_edges([source, first, second, added], result);
    });

    it('keeps a full target at capacity when replacing a link', () => {
        const first = node('first', source_type, 0, -100);
        const second = node('second', source_type, 0, 100);
        const join = node('join', join_type, 600, 0);
        const added = node('added', source_type, 300, 0);
        const edges = [make_edge('first', 'join'), make_edge('second', 'join')];

        const result = auto_connect([first, second, join, added], edges, 'added');

        expect(result.filter((edge) => edge.to === 'join')).toHaveLength(2);
        expect(result.some((edge) => edge.id === 'added->join')).toBe(true);
        expect_sound_edges([first, second, join, added], result);
    });
});

describe('remove_node_and_reconnect rules', () => {
    it('only bridges as many links as the source can hold', () => {
        const source = node('source', source_type, 0, 0);
        const split = node('split', split_type, 300, 0);
        const first = node('first', sink_type, 600, -100);
        const second = node('second', sink_type, 600, 100);
        const edges = [
            make_edge('source', 'split'),
            make_edge('split', 'first'),
            make_edge('split', 'second'),
        ];

        const result = remove_node_and_reconnect([source, split, first, second], edges, 'split');

        expect(result.map((edge) => edge.id)).toEqual(['source->first']);
    });

    it('only bridges as many links as the target can hold', () => {
        const first = node('first', source_type, 0, -100);
        const second = node('second', source_type, 0, 100);
        const join = node('join', join_type, 300, 0);
        const sink = node('sink', sink_type, 600, 0);
        const edges = [
            make_edge('first', 'join'),
            make_edge('second', 'join'),
            make_edge('join', 'sink'),
        ];

        const result = remove_node_and_reconnect([first, second, join, sink], edges, 'join');

        expect(result.map((edge) => edge.id)).toEqual(['first->sink']);
    });

    it('does not restore a cycle that passed through the deleted object', () => {
        const a = node('a', map_type, 0, 0);
        const middle = node('middle', map_type, 300, 0);
        const b = node('b', map_type, 600, 0);
        const edges = [make_edge('a', 'middle'), make_edge('middle', 'b'), make_edge('b', 'a')];

        const result = remove_node_and_reconnect([a, middle, b], edges, 'middle');

        expect(result.map((edge) => edge.id)).toEqual(['b->a']);
    });

    it('restores the cycle when feedback loops are enabled', () => {
        const a = node('a', map_type, 0, 0);
        const middle = node('middle', map_type, 300, 0);
        const b = node('b', map_type, 600, 0);
        const edges = [make_edge('a', 'middle'), make_edge('middle', 'b'), make_edge('b', 'a')];

        const result = remove_node_and_reconnect([a, middle, b], edges, 'middle', {
            enforce_acyclic: false,
        });

        expect(result.map((edge) => edge.id)).toEqual(['b->a', 'a->b']);
    });

    it('does not add a bridge that duplicates an indirect path', () => {
        const a = node('a', split_type, 0, 0);
        const middle = node('middle', map_type, 300, 0);
        const b = node('b', join_type, 600, 0);
        const side = node('side', map_type, 300, 300);
        const edges = [
            make_edge('a', 'middle'),
            make_edge('middle', 'b'),
            make_edge('a', 'side'),
            make_edge('side', 'b'),
        ];

        const result = remove_node_and_reconnect([a, middle, b, side], edges, 'middle');

        expect(result.map((edge) => edge.id)).toEqual(['a->side', 'side->b']);
    });

    it('ignores bridges to objects that are no longer on the canvas', () => {
        const a = node('a', map_type, 0, 0);
        const middle = node('middle', map_type, 300, 0);
        const edges = [make_edge('a', 'middle'), make_edge('middle', 'missing')];

        expect(remove_node_and_reconnect([a, middle], edges, 'middle')).toEqual([]);
    });
});

describe('make_room_for_node', () => {
    it('pushes a right neighbour away from the anchor', () => {
        const anchor = node('anchor', map_type, 100, 0);
        const neighbour = node('neighbour', map_type, 150, 0);
        const result = make_room_for_node([anchor, neighbour], 'anchor');

        expect(result[1].position.x).toBe(100 + PIPELINE_NODE_WIDTH + 56);
    });

    it('pushes a left neighbour away from the anchor', () => {
        const neighbour = node('neighbour', map_type, 0, 0);
        const anchor = node('anchor', map_type, 200, 0);
        const result = make_room_for_node([neighbour, anchor], 'anchor');

        expect(result[0].position.x).toBe(200 - 56 - PIPELINE_NODE_WIDTH);
    });

    it('cascades pushes through a crowded row', () => {
        const anchor = node('anchor', map_type, 100, 0);
        const first = node('first', map_type, 150, 0);
        const second = node('second', map_type, 450, 0);
        const result = make_room_for_node([anchor, first, second], 'anchor');

        expect(result[1].position.x).toBe(100 + PIPELINE_NODE_WIDTH + 56);
        expect(result[2].position.x).toBe(100 + PIPELINE_NODE_WIDTH * 2 + 56 * 2);
    });

    it('leaves vertically separated objects alone', () => {
        const anchor = node('anchor', map_type, 100, 0);
        const above = node('above', map_type, 100, 400);
        const result = make_room_for_node([anchor, above], 'anchor');

        expect(result[1]).toBe(above);
    });

    it('returns the original list for an unknown anchor', () => {
        const nodes = [node('a'), node('b')];

        expect(make_room_for_node(nodes, 'missing')).toBe(nodes);
    });
});

describe('topological_order', () => {
    it('orders dependencies before dependants', () => {
        const a = node('a');
        const b = node('b');
        const c = node('c');
        const ordered = topological_order([c, b, a], [make_edge('a', 'b'), make_edge('b', 'c')]);
        const index = (id: string) => ordered.findIndex((current) => current.id === id);

        expect(ordered).toHaveLength(3);
        expect(index('a')).toBeLessThan(index('b'));
        expect(index('b')).toBeLessThan(index('c'));
    });

    it('keeps isolated nodes in the result', () => {
        const a = node('a');
        const b = node('b');
        const isolated = node('isolated');
        const ordered = topological_order([isolated, a, b], [make_edge('a', 'b')]);

        expect(ordered.map((current) => current.id).sort()).toEqual(['a', 'b', 'isolated']);
    });

    it('returns every node even when the graph contains a cycle', () => {
        const a = node('a');
        const b = node('b');
        const c = node('c');
        const ordered = topological_order([a, b, c], [make_edge('a', 'b'), make_edge('b', 'a')]);

        expect(ordered).toHaveLength(3);
        expect(ordered.map((current) => current.id).sort()).toEqual(['a', 'b', 'c']);
    });
});

describe('edge geometry', () => {
    it('draws a cubic curve by default', () => {
        expect(edge_path({ x: 0, y: 0 }, { x: 200, y: 100 })).toBe(
            'M 0 0 C 84 0, 116 100, 200 100',
        );
    });

    it('draws a forward orthogonal link with one midpoint turn', () => {
        expect(edge_path({ x: 0, y: 0 }, { x: 200, y: 100 }, 'orthogonal')).toBe(
            'M 0 0 H 100 V 100 H 200',
        );
    });

    it('draws a backward orthogonal link with entry and exit stubs', () => {
        expect(edge_path({ x: 300, y: 0 }, { x: 200, y: 100 }, 'orthogonal')).toBe(
            'M 300 0 H 328 V 50 H 172 V 100 H 200',
        );
    });

    it('uses the detour for short forward gaps', () => {
        expect(edge_path({ x: 0, y: 0 }, { x: 40, y: 100 }, 'orthogonal')).toBe(
            'M 0 0 H 28 V 50 H 12 V 100 H 40',
        );
    });

    it('keeps orthogonal links straight when both ends share a row', () => {
        expect(edge_path({ x: 0, y: 50 }, { x: 200, y: 50 }, 'orthogonal')).toBe(
            'M 0 50 H 100 V 50 H 200',
        );
    });

    it('anchors the midpoint on the curve or the orthogonal turn', () => {
        expect(edge_midpoint({ x: 0, y: 0 }, { x: 200, y: 100 })).toEqual({
            x: 100,
            y: 50,
        });
        expect(edge_midpoint({ x: 0, y: 0 }, { x: 200, y: 100 }, 'orthogonal')).toEqual({
            x: 100,
            y: 50,
        });
        expect(edge_midpoint({ x: 300, y: 0 }, { x: 200, y: 100 }, 'orthogonal')).toEqual({
            x: 250,
            y: 50,
        });
    });
});

function orthogonal_segments(path: string): Array<[Point, Point]> {
    const tokens = path.split(' ');
    const segments: Array<[Point, Point]> = [];
    let current: Point = { x: 0, y: 0 };

    for (let index = 0; index < tokens.length;) {
        const command = tokens[index];
        index += 1;

        if (command === 'M') {
            current = { x: Number(tokens[index]), y: Number(tokens[index + 1]) };
            index += 2;
        } else if (command === 'H') {
            const next = { x: Number(tokens[index]), y: current.y };
            index += 1;
            segments.push([current, next]);
            current = next;
        } else if (command === 'V') {
            const next = { x: current.x, y: Number(tokens[index]) };
            index += 1;
            segments.push([current, next]);
            current = next;
        } else {
            throw new Error(`Unexpected command ${command}`);
        }
    }

    return segments;
}

function segment_crosses_rect(start: Point, end: Point, rect: EdgeObstacle): boolean {
    if (start.x === end.x) {
        const top = Math.min(start.y, end.y);
        const bottom = Math.max(start.y, end.y);
        return (
            start.x > rect.left && start.x < rect.right && top < rect.bottom && bottom > rect.top
        );
    }

    const left = Math.min(start.x, end.x);
    const right = Math.max(start.x, end.x);
    return start.y > rect.top && start.y < rect.bottom && left < rect.right && right > rect.left;
}

function expect_clear_of(segments: Array<[Point, Point]>, obstacles: EdgeObstacle[]): void {
    for (const [start, end] of segments) {
        for (const obstacle of obstacles) {
            expect(segment_crosses_rect(start, end, obstacle)).toBe(false);
        }
    }
}

describe('edge routing around objects', () => {
    const source: EdgeObstacle = { left: 500, top: 100, right: 728, bottom: 252 };
    const target: EdgeObstacle = { left: 0, top: 100, right: 228, bottom: 252 };
    const from = { x: source.right, y: 176 };
    const to = { x: target.left, y: 176 };

    it('describes the card rectangle including its grown height', () => {
        const tall_type = make_type({
            required: Array.from({ length: 8 }, (_, index) => ({
                name: `field_${index}`,
                type: 'text' as const,
            })),
        });
        const current = make_node(
            'tall',
            tall_type,
            { x: 30, y: 40 },
            Object.fromEntries(
                Array.from({ length: 8 }, (_, index) => [`field_${index}`, `value ${index}`]),
            ),
        );

        expect(current.card_height).toBeGreaterThan(PIPELINE_NODE_HEIGHT);
        expect(node_obstacle(current)).toEqual({
            left: 30,
            top: 40,
            right: 30 + PIPELINE_NODE_WIDTH,
            bottom: 40 + current.card_height,
        });
    });

    it('keeps a clear forward link on the plain curve', () => {
        const obstacles: EdgeObstacle[] = [{ left: 0, top: 400, right: 228, bottom: 552 }];

        expect(edge_path({ x: 0, y: 0 }, { x: 400, y: 100 }, 'curved', obstacles)).toBe(
            'M 0 0 C 168 0, 232 100, 400 100',
        );
    });

    it('leaves right and arrives left on a backward link, clear of both cards', () => {
        const path = edge_path(from, to, 'orthogonal', [source, target]);
        const segments = orthogonal_segments(path);

        expect_clear_of(segments, [source, target]);
        expect(segments[0][1].x).toBeGreaterThan(from.x);
        expect(segments[segments.length - 1][0].x).toBeLessThan(to.x);
        expect(segments[segments.length - 1][1]).toEqual(to);
    });

    it('detours around an object sitting between a forward pair', () => {
        const middle: EdgeObstacle = { left: 300, top: 100, right: 528, bottom: 252 };
        const path = edge_path({ x: 228, y: 176 }, { x: 600, y: 176 }, 'orthogonal', [middle]);
        const segments = orthogonal_segments(path);

        expect_clear_of(segments, [middle]);
        expect(segments[0][1].x).toBeGreaterThan(228);
        expect(segments[segments.length - 1][1]).toEqual({ x: 600, y: 176 });
    });

    it('starts the rounded curve rightward and ends it leftward', () => {
        const path = edge_path(from, to, 'curved', [source, target]);
        const points = [...path.matchAll(/([-\d.]+) ([-\d.]+)/g)].map((match) => ({
            x: Number(match[1]),
            y: Number(match[2]),
        }));

        expect(points[0]).toEqual(from);
        expect(points[1].x).toBeGreaterThan(from.x);
        expect(points[points.length - 1]).toEqual(to);
        expect(points[points.length - 2].x).toBeLessThan(to.x);
    });

    it('keeps the delete anchor on the routed link', () => {
        const path = edge_path(from, to, 'orthogonal', [source, target]);
        const midpoint = edge_midpoint(from, to, 'orthogonal', [source, target]);
        const on_path = orthogonal_segments(path).some(([start, end]) => {
            const length = distance(start, end);
            const along =
                length === 0
                    ? 0
                    : ((midpoint.x - start.x) * (end.x - start.x) +
                          (midpoint.y - start.y) * (end.y - start.y)) /
                      (length * length);

            return (
                along >= 0 &&
                along <= 1 &&
                Math.abs(distance(start, midpoint) + distance(midpoint, end) - length) < 1e-6
            );
        });

        expect(on_path).toBe(true);
    });
});

describe('distance', () => {
    it('measures Euclidean distance', () => {
        expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
        expect(distance({ x: 2, y: 2 }, { x: 2, y: 2 })).toBe(0);
    });
});

describe('additional port and layout edge cases', () => {
    it('breaks port-order ties by edge id when endpoints share a position', () => {
        const split = node('split', split_type, 0, 0);
        const first = node('first', map_type, 400, 100);
        const second = node('second', map_type, 400, 100);
        const edges = [make_edge('split', 'second'), make_edge('split', 'first')];
        const ports = resolve_edge_ports(edges, [split, first, second]);

        expect(ports.size).toBe(2);
        expect(ports.get('split->first')!.from.y).toBeLessThan(ports.get('split->second')!.from.y);
    });

    it('orders shared fan-in slots deterministically too', () => {
        const target = node('target', join_type, 400, 0);
        const first = node('first', source_type, 100, 50);
        const second = node('second', source_type, 100, 50);
        const edges = [make_edge('second', 'target'), make_edge('first', 'target')];
        const ports = resolve_edge_ports(edges, [target, first, second]);

        expect(ports.get('first->target')!.to.y).toBeLessThan(ports.get('second->target')!.to.y);
    });

    it('cascades pushes to the left through a crowded row', () => {
        const anchor = node('anchor', map_type, 300, 0);
        const near = node('near', map_type, 250, 0);
        const far = node('far', map_type, 0, 0);
        const result = make_room_for_node([far, near, anchor], 'anchor');
        const by_id = new Map(result.map((current) => [current.id, current.position.x]));

        expect(by_id.get('anchor')).toBe(300);
        expect(by_id.get('near')).toBe(300 - 56 - PIPELINE_NODE_WIDTH);
        expect(by_id.get('far')).toBeLessThan(by_id.get('near')! - PIPELINE_NODE_WIDTH);
    });

    it('sorts several colliders on both sides before pushing', () => {
        const anchor = node('anchor', map_type, 300, 0);
        const left_far = node('left-far', map_type, 0, 0);
        const left_near = node('left-near', map_type, 250, 0);
        const right_near = node('right-near', map_type, 350, 0);
        const right_far = node('right-far', map_type, 500, 0);
        const result = make_room_for_node(
            [left_far, left_near, anchor, right_near, right_far],
            'anchor',
        );
        const by_id = new Map(result.map((current) => [current.id, current.position.x]));

        expect(by_id.get('anchor')).toBe(300);
        expect(by_id.get('left-near')).toBeLessThan(300);
        expect(by_id.get('left-far')).toBeLessThan(by_id.get('left-near')!);
        expect(by_id.get('right-near')).toBeGreaterThan(300);
        expect(by_id.get('right-far')).toBeGreaterThanOrEqual(by_id.get('right-near')!);
    });

    it('returns the edges unchanged when the new object has no free slot', () => {
        const left = node('left', source_type, 0, 0);
        const full = node('full', map_type, 300, 0);
        const right = node('right', sink_type, 600, 0);
        const edges = [make_edge('left', 'full'), make_edge('full', 'right')];

        expect(auto_connect([left, full, right], edges, 'full')).toBe(edges);
    });

    it('measures a zero-length link segment as a point distance', () => {
        const from = node('from', map_type, 0, 0);
        const to = node('to', map_type, PIPELINE_NODE_WIDTH, 0);
        const middle = node('middle', map_type, PIPELINE_NODE_WIDTH / 2, from.card_height / 2);
        const edges = [make_edge('from', 'to')];
        const result = auto_connect([from, to, middle], edges, 'middle');

        expect(result.map((edge) => edge.id)).toEqual(['from->middle', 'middle->to']);
    });

    it('skips dangling and direction-incompatible links when looking for an insertion', () => {
        const from = node('from', source_type, 0, 0);
        const to = node('to', sink_type, 400, 0);
        const middle = node('middle', map_type, 200, 0);
        const backwards = node('backwards', sink_type, 0, 0);
        const edges = [
            make_edge('missing', 'backwards'),
            make_edge('backwards', 'from'),
            make_edge('from', 'to'),
        ];
        const result = auto_connect([from, to, middle, backwards], edges, 'middle');

        expect(result.map((edge) => edge.id)).toContain('from->middle');
        expect(result.map((edge) => edge.id)).toContain('middle->to');
    });

    it('ignores edges that reference unknown nodes when ordering', () => {
        const only = node('only');

        expect(topological_order([only], [make_edge('only', 'missing')])).toEqual([only]);
    });
});
