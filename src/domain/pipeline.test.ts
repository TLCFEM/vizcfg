import { describe, expect, it, vi } from 'vitest';
import { createSignal, flush } from 'solid-js';
import { create_pipeline_controller } from './pipeline';
import { PIPELINE_NODE_HEIGHT, PIPELINE_NODE_WIDTH } from './graph';
import {
    BUILTIN_SOURCE_ID,
    ObjectTypeRegistry,
    object_type_registry,
    type ObjectTypeSchema,
} from './object-type';

function create_controller() {
    return create_pipeline_controller(object_type_registry);
}

function add(
    controller: ReturnType<typeof create_controller>,
    type_id: string,
    x: number,
    y: number,
) {
    const node = controller.add_node(type_id, { x, y });
    flush();
    return node;
}

function add_chain(controller: ReturnType<typeof create_controller>) {
    const source = add(controller, 'http-source', 100, 100);
    const middle = add(controller, 'map', 400, 100);
    const sink = add(controller, 'console-sink', 700, 100);

    return { source: source!, middle: middle!, sink: sink! };
}

describe('pipeline controller state', () => {
    it('starts empty with a default name', () => {
        const controller = create_controller();

        expect(controller.nodes()).toEqual([]);
        expect(controller.edges()).toEqual([]);
        expect(controller.pipeline_name()).toBe('Untitled pipeline');
        expect(controller.selected_id()).toBeNull();
        expect(controller.selected_node()).toBeUndefined();
        expect(controller.stats()).toEqual({ nodes: 0, links: 0, invalid: 0 });
    });

    it('rejects unknown and built-in object types', () => {
        const controller = create_controller();

        expect(controller.add_node('missing', { x: 0, y: 0 })).toBeUndefined();
        expect(controller.add_node(BUILTIN_SOURCE_ID, { x: 0, y: 0 })).toBeUndefined();
        flush();

        expect(controller.nodes()).toEqual([]);
    });

    it('generates ids without randomUUID on insecure origins', () => {
        vi.stubGlobal('crypto', {
            getRandomValues(bytes: Uint8Array) {
                bytes.set([0xde, 0xad, 0xbe, 0xef]);
                return bytes;
            },
        });

        try {
            const controller = create_controller();
            const map = add(controller, 'map', 400, 100)!;

            expect(map.id).toBe('map-deadbeef');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('creates configured nodes with default values', () => {
        const controller = create_controller();
        const map = add(controller, 'map', 400, 100)!;

        expect(map.object_type.id).toBe('map');
        expect(map.properties.expression).toBe('({ id: item.id, name: item.title })');
        expect(map.properties.drop_unmapped).toBe(true);
        expect(map.properties.output_schema).toBe('{}');
    });

    it('centres a new node on the drop point', () => {
        const controller = create_controller();
        const source = add(controller, 'http-source', 100, 100)!;

        expect(source.position).toEqual({
            x: 100 - PIPELINE_NODE_WIDTH / 2,
            y: 100 - PIPELINE_NODE_HEIGHT / 2,
        });
    });

    it('numbers repeated object labels', () => {
        const controller = create_controller();
        const first = add(controller, 'map', 300, 0)!;
        const second = add(controller, 'map', 900, 300)!;

        expect(first.label).toBe('Map Fields 1');
        expect(second.label).toBe('Map Fields 2');
    });

    it('keeps earlier drops when several are added in the same batch', () => {
        const controller = create_controller();
        const first = controller.add_node('map', { x: 100, y: 100 })!;
        const second = controller.add_node('map', { x: 400, y: 100 })!;
        flush();

        expect(controller.nodes().map((node) => node.id)).toEqual([first.id, second.id]);
        expect(controller.edges().map((edge) => edge.id)).toEqual([`${first.id}->${second.id}`]);
        expect(first.label).toBe('Map Fields 1');
        expect(second.label).toBe('Map Fields 2');
    });

    it('links nodes that were added in the same batch', () => {
        const controller = create_controller();
        const first = controller.add_node('map', { x: 100, y: 100 })!;
        const second = controller.add_node('map', { x: 2000, y: 900 })!;

        expect(controller.add_link(first.id, second.id)).toEqual({ ok: true, reason: '' });
        flush();

        expect(controller.edges().map((edge) => edge.id)).toEqual([`${first.id}->${second.id}`]);
    });

    it('selects the most recently added node', () => {
        const controller = create_controller();
        const source = add(controller, 'http-source', 100, 100)!;

        expect(controller.selected_id()).toBe(source.id);
        expect(controller.selected_node()?.id).toBe(source.id);

        controller.select_node(null);
        flush();

        expect(controller.selected_node()).toBeUndefined();
    });

    it('renames and moves nodes immutably', () => {
        const controller = create_controller();
        const source = add(controller, 'http-source', 100, 100)!;

        controller.rename_node(source.id, 'Ingest');
        controller.move_node(source.id, { x: 640, y: 320 });
        flush();

        const moved = controller.node_by_id(source.id)!;

        expect(moved.label).toBe('Ingest');
        expect(moved.position).toEqual({ x: 640, y: 320 });
        expect(moved).not.toBe(source);
    });

    it('updates and coerces properties', () => {
        const controller = create_controller();
        const source = add(controller, 'http-source', 100, 100)!;

        controller.update_property(source.id, 'timeout_ms', '2500');
        controller.update_property(source.id, 'url', 'https://changed.example');
        flush();

        const updated = controller.node_by_id(source.id)!;

        expect(updated.properties.timeout_ms).toBe(2500);
        expect(updated.properties.url).toBe('https://changed.example');
    });
});

describe('automatic linking and validity', () => {
    it('connects a dropped chain of objects', () => {
        const controller = create_controller();
        const { source, middle, sink } = add_chain(controller);

        expect(controller.edges().map((edge) => edge.id)).toEqual([
            `${source.id}->${middle.id}`,
            `${middle.id}->${sink.id}`,
        ]);
    });

    it('counts used slots per node', () => {
        const controller = create_controller();
        const { source, middle, sink } = add_chain(controller);
        const counts = controller.link_counts();

        expect(counts.get(source.id)).toEqual({ input: 0, output: 1 });
        expect(counts.get(middle.id)).toEqual({ input: 1, output: 1 });
        expect(counts.get(sink.id)).toEqual({ input: 1, output: 0 });
    });

    it('connects a sink dropped far from the only source', () => {
        const controller = create_controller();
        const source = add(controller, 'http-source', 100, 100)!;
        const sink = add(controller, 'console-sink', 2200, 900)!;

        expect(controller.edges().map((edge) => edge.id)).toEqual([`${source.id}->${sink.id}`]);
    });

    it('reports a valid chain', () => {
        const controller = create_controller();
        add_chain(controller);

        expect(controller.stats()).toEqual({ nodes: 3, links: 2, invalid: 0 });
        expect([...controller.invalid_node_ids()]).toEqual([]);
    });

    it('flags objects whose required slots are unmet', () => {
        const controller = create_controller();
        const isolated = add(controller, 'map', 1500, 800)!;

        expect([...controller.invalid_node_ids()]).toEqual([isolated.id]);
        expect(controller.stats().invalid).toBe(1);
        expect(controller.node_issues(isolated.id).map((issue) => issue.key)).toEqual([
            'inputs',
            'outputs',
        ]);
    });

    it('combines property and slot issues', () => {
        const controller = create_controller();
        const { middle } = add_chain(controller);

        controller.update_property(middle.id, 'expression', '');
        flush();

        const issues = controller.node_issues(middle.id);

        expect(issues.map((issue) => issue.key)).toEqual(['expression']);
        expect(controller.stats().invalid).toBe(1);
    });

    it('returns no issues for an unknown node', () => {
        const controller = create_controller();

        expect(controller.node_issues('missing')).toEqual([]);
    });
});

describe('manual links', () => {
    function disconnected_pair() {
        const controller = create_controller();
        const source = add(controller, 'http-source', 0, 0)!;
        const map = add(controller, 'map', 2000, 0)!;

        return { controller, source, map };
    }

    it('adds a compatible link and rejects duplicates', () => {
        const { controller, source, map } = disconnected_pair();

        expect(controller.add_link(source.id, map.id)).toEqual({ ok: true, reason: '' });
        flush();
        expect(controller.edges()).toHaveLength(1);

        expect(controller.add_link(source.id, map.id)).toEqual({
            ok: false,
            reason: 'These objects are already linked.',
        });
    });

    it('removes links by id', () => {
        const { controller, source, map } = disconnected_pair();
        controller.add_link(source.id, map.id);
        flush();

        const edge_id = controller.edges()[0].id;

        expect(controller.remove_link('missing')).toBe(false);
        expect(controller.remove_link(edge_id)).toBe(true);
        flush();
        expect(controller.edges()).toEqual([]);
    });

    it('rejects cycles', () => {
        const controller = create_controller();
        const first = add(controller, 'map', 0, 0)!;
        const second = add(controller, 'map', 2000, 0)!;

        controller.add_link(first.id, second.id);
        flush();

        const result = controller.add_link(second.id, first.id);

        expect(result.ok).toBe(false);
        expect(result.reason).toBe('That link would create a cycle.');
    });

    it('allows loops and highlights them once acyclic graphs are required', () => {
        const [acyclic, set_acyclic] = createSignal(false);
        const controller = create_pipeline_controller(object_type_registry, {
            enforce_acyclic: acyclic,
        });
        const first = add(controller, 'map', 0, 0)!;
        const second = add(controller, 'map', 2000, 0)!;

        expect(controller.add_link(first.id, second.id)).toEqual({ ok: true, reason: '' });
        flush();
        expect(controller.add_link(second.id, first.id)).toEqual({ ok: true, reason: '' });
        flush();

        expect(controller.edges()).toHaveLength(2);
        expect([...controller.cycle_node_ids()]).toEqual([]);
        expect([...controller.invalid_edge_ids()]).toEqual([]);
        expect(controller.stats().invalid).toBe(0);

        set_acyclic(true);
        flush();

        expect([...controller.cycle_node_ids()].sort()).toEqual([first.id, second.id].sort());
        expect([...controller.cycle_edge_ids()].sort()).toEqual(
            controller
                .edges()
                .map((edge) => edge.id)
                .sort(),
        );
        expect([...controller.invalid_edge_ids()].sort()).toEqual(
            controller
                .edges()
                .map((edge) => edge.id)
                .sort(),
        );
        expect(controller.stats().invalid).toBe(2);
        expect(controller.node_issues(first.id).map((issue) => issue.key)).toContain('cycle');
        expect(controller.node_issues(second.id).map((issue) => issue.key)).toContain('cycle');

        set_acyclic(false);
        flush();

        expect([...controller.cycle_node_ids()]).toEqual([]);
        expect([...controller.invalid_edge_ids()]).toEqual([]);
        expect(controller.stats().invalid).toBe(0);
        expect(controller.edges()).toHaveLength(2);
    });

    it('keeps loop links when acyclic graphs are required but only flags them', () => {
        const [acyclic, set_acyclic] = createSignal(false);
        const controller = create_pipeline_controller(object_type_registry, {
            enforce_acyclic: acyclic,
        });
        const first = add(controller, 'map', 0, 0)!;
        const second = add(controller, 'map', 2000, 0)!;

        controller.add_link(first.id, second.id);
        controller.add_link(second.id, first.id);
        flush();

        set_acyclic(true);
        flush();

        expect(controller.edges()).toHaveLength(2);
        expect(controller.add_link(second.id, first.id).ok).toBe(false);
    });

    it('rejects links beyond the input capacity', () => {
        const controller = create_controller();
        const first = add(controller, 'http-source', 0, 0)!;
        const second = add(controller, 'file-source', 0, 800)!;
        const map = add(controller, 'map', 2000, 0)!;

        expect(controller.add_link(first.id, map.id).ok).toBe(true);
        flush();
        const result = controller.add_link(second.id, map.id);

        expect(result).toEqual({
            ok: false,
            reason: `${map.label} already uses all 1 input slot.`,
        });
    });

    it('does not duplicate a link added in the same batch', () => {
        const { controller, source, map } = disconnected_pair();

        expect(controller.add_link(source.id, map.id).ok).toBe(true);
        expect(controller.add_link(source.id, map.id)).toEqual({
            ok: false,
            reason: 'These objects are already linked.',
        });
        flush();

        expect(controller.edges()).toHaveLength(1);
    });

    it('does not overflow an output slot within the same batch', () => {
        const controller = create_controller();
        const source = add(controller, 'http-source', 0, 0)!;
        const first = add(controller, 'map', 2000, 0)!;
        const second = add(controller, 'map', 2000, 800)!;

        expect(controller.add_link(source.id, first.id).ok).toBe(true);
        expect(controller.add_link(source.id, second.id)).toEqual({
            ok: false,
            reason: `${source.label} already uses all 1 output slot.`,
        });
        flush();

        expect(controller.edges().map((edge) => edge.id)).toEqual([`${source.id}->${first.id}`]);
    });

    it('does not overflow an input slot within the same batch', () => {
        const controller = create_controller();
        const first = add(controller, 'http-source', 0, 0)!;
        const second = add(controller, 'file-source', 0, 800)!;
        const map = add(controller, 'map', 2000, 0)!;

        expect(controller.add_link(first.id, map.id).ok).toBe(true);
        expect(controller.add_link(second.id, map.id)).toEqual({
            ok: false,
            reason: `${map.label} already uses all 1 input slot.`,
        });
        flush();

        expect(controller.edges().map((edge) => edge.id)).toEqual([`${first.id}->${map.id}`]);
    });

    it('reports each link removal only once within the same batch', () => {
        const { controller, source, map } = disconnected_pair();
        controller.add_link(source.id, map.id);
        flush();
        const edge_id = controller.edges()[0].id;

        expect(controller.remove_link(edge_id)).toBe(true);
        expect(controller.remove_link(edge_id)).toBe(false);
        flush();

        expect(controller.edges()).toEqual([]);
    });

    it('reuses a freed slot after unlinking', () => {
        const { controller, source, map } = disconnected_pair();

        controller.add_link(source.id, map.id);
        flush();
        const edge_id = controller.edges()[0].id;

        expect(controller.remove_link(edge_id)).toBe(true);
        flush();
        expect(controller.add_link(source.id, map.id)).toEqual({ ok: true, reason: '' });
        flush();

        expect(controller.edges().map((edge) => edge.id)).toEqual([edge_id]);
    });
});

describe('deleting and resetting', () => {
    it('bridges neighbours when a node is deleted', () => {
        const controller = create_controller();
        const { source, middle, sink } = add_chain(controller);

        controller.select_node(middle.id);
        flush();
        controller.delete_node(middle.id);
        flush();

        expect(controller.nodes().map((node) => node.id)).toEqual([source.id, sink.id]);
        expect(controller.edges().map((edge) => edge.id)).toEqual([`${source.id}->${sink.id}`]);
        expect(controller.selected_id()).toBeNull();
    });

    it('ignores deletes of unknown nodes', () => {
        const controller = create_controller();
        const { source } = add_chain(controller);

        controller.delete_node('missing');
        flush();

        expect(controller.node_by_id(source.id)).toBeDefined();
    });

    it('lets a bridged link be removed and added again', () => {
        const controller = create_controller();
        const { source, middle, sink } = add_chain(controller);

        controller.delete_node(middle.id);
        flush();

        const bridge_id = `${source.id}->${sink.id}`;
        expect(controller.edges().map((edge) => edge.id)).toEqual([bridge_id]);

        expect(controller.remove_link(bridge_id)).toBe(true);
        flush();
        expect(controller.add_link(source.id, sink.id)).toEqual({ ok: true, reason: '' });
        flush();

        expect(controller.edges().map((edge) => edge.id)).toEqual([bridge_id]);
    });

    it('clears the whole workspace on reset', () => {
        const controller = create_controller();
        add_chain(controller);
        controller.set_pipeline_name('Named');

        controller.reset();
        flush();

        expect(controller.nodes()).toEqual([]);
        expect(controller.edges()).toEqual([]);
        expect(controller.selected_id()).toBeNull();
        expect(controller.pipeline_name()).toBe('Untitled pipeline');
        expect(controller.stats()).toEqual({ nodes: 0, links: 0, invalid: 0 });
    });
});

describe('layout and export', () => {
    it('reflows a chain into left-to-right columns', () => {
        const controller = create_controller();
        const { source, middle, sink } = add_chain(controller);

        controller.move_node(source.id, { x: 600, y: 600 });
        controller.move_node(middle.id, { x: 100, y: 100 });
        controller.move_node(sink.id, { x: 300, y: 900 });
        flush();

        controller.tidy_up();
        flush();

        expect(controller.node_by_id(source.id)!.position.x).toBeLessThan(
            controller.node_by_id(middle.id)!.position.x,
        );
        expect(controller.node_by_id(middle.id)!.position.x).toBeLessThan(
            controller.node_by_id(sink.id)!.position.x,
        );
    });

    it('exports the graph with the current pipeline name', () => {
        const controller = create_controller();
        const { middle } = add_chain(controller);

        controller.set_pipeline_name('Analytics');
        controller.update_property(middle.id, 'expression', 'item.value');
        flush();

        const config = controller.export_config();

        expect(config.name).toBe('Analytics');
        expect(config.nodes.map((node) => node.type)).toEqual([
            'http-source',
            'map',
            'console-sink',
        ]);
        expect(config.nodes[1].properties.expression).toBe('item.value');
        expect(config.edges).toHaveLength(2);
    });
});

describe('configuration import', () => {
    it('rebuilds nodes, properties, links, and the pipeline name', () => {
        const controller = create_controller();
        const result = controller.load_config({
            name: 'Uploaded pipeline',
            version: 1,
            entry: 'builtin.source',
            exit: 'builtin.sink',
            nodes: [
                {
                    id: 'source-1',
                    type: 'http-source',
                    label: 'Fetched items',
                    properties: { url: 'https://api.example.com/items' },
                },
                {
                    id: 'map-1',
                    type: 'map',
                    label: 'Reshape',
                    properties: {
                        expression: 'item.value',
                        output_schema: { type: 'object' },
                    },
                },
                {
                    id: 'sink-1',
                    type: 'console-sink',
                    label: 'Print',
                    properties: {},
                },
            ],
            edges: [
                { from: 'source-1', to: 'map-1' },
                { from: 'map-1', to: 'sink-1' },
            ],
        });
        flush();

        expect(result.ok).toBe(true);
        expect(result.nodes).toBe(3);
        expect(result.edges).toBe(2);
        expect(controller.pipeline_name()).toBe('Uploaded pipeline');
        expect(controller.nodes().map((node) => node.id)).toEqual(['source-1', 'map-1', 'sink-1']);
        expect(controller.edges().map((edge) => edge.id)).toEqual([
            'source-1->map-1',
            'map-1->sink-1',
        ]);
        expect(controller.node_by_id('map-1')?.properties.expression).toBe('item.value');
        expect(controller.node_by_id('map-1')?.properties.output_schema).toBe('{"type":"object"}');
        expect(controller.export_config().nodes[1].properties.output_schema).toEqual({
            type: 'object',
        });

        const positions = controller.nodes().map((node) => node.position.x);
        expect(new Set(positions).size).toBeGreaterThan(1);
    });

    it('rejects unknown object types without touching the canvas', () => {
        const controller = create_controller();
        const existing = add(controller, 'map', 400, 100)!;

        const result = controller.load_config({
            name: 'Broken',
            version: 1,
            entry: 'builtin.source',
            exit: 'builtin.sink',
            nodes: [{ id: 'missing-1', type: 'missing', label: 'Missing', properties: {} }],
            edges: [],
        });
        flush();

        expect(result.ok).toBe(false);
        expect(result.unknown_types).toEqual(['missing']);
        expect(result.message).toContain('missing');
        expect(controller.nodes().map((node) => node.id)).toEqual([existing.id]);
    });

    it('skips reserved built-in declarations and their links', () => {
        const controller = create_controller();
        const result = controller.load_config({
            name: 'With endpoints',
            version: 1,
            entry: 'builtin.source',
            exit: 'builtin.sink',
            nodes: [
                { id: 'start', type: 'builtin.source', label: 'Start', properties: {} },
                { id: 'map-1', type: 'map', label: 'Map', properties: {} },
            ],
            edges: [{ from: 'start', to: 'map-1' }],
        });
        flush();

        expect(result.ok).toBe(true);
        expect(controller.nodes().map((node) => node.id)).toEqual(['map-1']);
        expect(controller.edges()).toEqual([]);
        expect(result.message).toContain('built-in declaration');
    });
});

describe('palette connection affinity', () => {
    it('reports input and output directions around the selected object', () => {
        const controller = create_controller();
        add(controller, 'map', 4000, 4000);

        expect(controller.connection_affinity('http-source')).toEqual({
            input: true,
            output: false,
        });
        expect(controller.connection_affinity('console-sink')).toEqual({
            input: false,
            output: true,
        });
        expect(controller.connection_affinity('map')).toEqual({
            input: true,
            output: true,
        });
        expect(controller.connection_affinity('missing')).toEqual({
            input: false,
            output: false,
        });
    });

    it('honours type conditions', () => {
        const registry = new ObjectTypeRegistry(
            {
                objects: [
                    {
                        type: 'anchor',
                        name: 'Anchor',
                        description: 'Links only to producers and consumers.',
                        inputs: { min: 1, max: 1 },
                        outputs: { min: 1, max: 1 },
                        precondition: ['producer'],
                        postcondition: ['consumer'],
                    },
                    {
                        type: 'producer',
                        name: 'Producer',
                        description: 'Feeds the anchor.',
                        inputs: { min: 0, max: 0 },
                        outputs: { min: 0, max: 1 },
                    },
                    {
                        type: 'consumer',
                        name: 'Consumer',
                        description: 'Consumes anchor output.',
                        inputs: { min: 1, max: 1 },
                        outputs: { min: 0, max: 0 },
                    },
                    {
                        type: 'blocked',
                        name: 'Blocked',
                        description: 'The anchor does not accept this type.',
                        inputs: { min: 1, max: 1 },
                        outputs: { min: 1, max: 1 },
                    },
                ],
            },
            [],
        );
        const controller = create_pipeline_controller(registry);
        controller.add_node('anchor', { x: 4000, y: 4000 });
        flush();

        expect(controller.connection_affinity('producer')).toEqual({
            input: true,
            output: false,
        });
        expect(controller.connection_affinity('consumer')).toEqual({
            input: false,
            output: true,
        });
        expect(controller.connection_affinity('blocked')).toEqual({
            input: false,
            output: false,
        });
    });

    it('stops offering a direction when the selected slot is full', () => {
        const controller = create_controller();
        const source = add(controller, 'http-source', 0, 0)!;
        const map = add(controller, 'map', 4000, 4000)!;

        expect(controller.connection_affinity('http-source').input).toBe(true);

        expect(controller.add_link(source.id, map.id).ok).toBe(true);
        flush();

        expect(controller.connection_affinity('http-source')).toEqual({
            input: false,
            output: false,
        });
    });

    it('clears every direction when nothing is selected', () => {
        const controller = create_controller();
        add(controller, 'map', 4000, 4000);
        controller.select_node(null);
        flush();

        expect(controller.connection_affinity('http-source')).toEqual({
            input: false,
            output: false,
        });
    });
});

describe('schema reconciliation', () => {
    function make_schema(type: string, name: string): ObjectTypeSchema {
        return {
            type,
            name,
            description: `${name} object.`,
            inputs: { min: 1, max: 1 },
            outputs: { min: 0, max: 1 },
        };
    }

    it('rebinds matching nodes, removes unknown ones, and prunes their links', () => {
        const [registry, set_registry] = createSignal(object_type_registry);
        // Tests read the active registry outside a reactive owner on purpose.
        // oxlint-disable-next-line solid/reactivity
        const controller = create_pipeline_controller(() => registry());
        const source = add(controller, 'http-source', 0, 0)!;
        const map = add(controller, 'map', 400, 0)!;
        const sink = add(controller, 'console-sink', 800, 0)!;

        flush();
        expect(controller.edges()).toHaveLength(2);

        // The uploaded schema keeps `map` (with a new description) but drops
        // both the source and sink definitions.
        const uploaded = new ObjectTypeRegistry(
            {
                name: 'Uploaded',
                objects: [
                    {
                        ...make_schema('map', 'Map Fields'),
                        inputs: { min: 1, max: 1 },
                        outputs: { min: 1, max: 1 },
                    },
                ],
            },
            [],
        );

        set_registry(uploaded);
        const update = controller.apply_schema(uploaded);
        flush();

        expect(update).toEqual({ updated: 1, removed: 2, edges_removed: 2 });
        expect(controller.nodes().map((node) => node.id)).toEqual([map.id]);
        expect(controller.node_by_id(map.id)?.object_type).toBe(uploaded.require('map'));
        expect(controller.edges()).toEqual([]);
        expect(controller.selected_id()).toBeNull();
        expect(controller.node_by_id(source.id)).toBeUndefined();
        expect(controller.node_by_id(sink.id)).toBeUndefined();
    });

    it('reports a no-op when the canvas already uses the active schema', () => {
        const controller = create_controller();
        add_chain(controller);

        const update = controller.apply_schema(object_type_registry);

        expect(update).toEqual({ updated: 0, removed: 0, edges_removed: 0 });
    });

    it('generates ids without any crypto support', () => {
        vi.stubGlobal('crypto', undefined);
        try {
            const controller = create_controller();
            const node = controller.add_node('map', { x: 0, y: 0 })!;

            expect(node.id).toMatch(/^map-[0-9a-f]{8}$/);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('generates ids from getRandomValues when randomUUID is missing', () => {
        vi.stubGlobal('crypto', {
            getRandomValues: (bytes: Uint8Array) => {
                bytes.set([0xde, 0xad, 0xbe, 0xef]);
                return bytes;
            },
        });
        try {
            const controller = create_controller();
            const node = controller.add_node('map', { x: 0, y: 0 })!;

            expect(node.id).toBe('map-deadbeef');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('uses the registry accessor for nodes added after a schema swap', () => {
        const [registry, set_registry] = createSignal(object_type_registry);
        // Tests read the active registry outside a reactive owner on purpose.
        // oxlint-disable-next-line solid/reactivity
        const controller = create_pipeline_controller(() => registry());
        const uploaded = new ObjectTypeRegistry(
            {
                name: 'Uploaded',
                objects: [make_schema('alpha', 'Alpha')],
            },
            [],
        );

        set_registry(uploaded);
        flush();

        const node = add(controller, 'alpha', 0, 0)!;

        expect(node.object_type.id).toBe('alpha');
        expect(controller.add_node('map', { x: 400, y: 0 })).toBeUndefined();
    });
});
