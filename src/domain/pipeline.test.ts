import { describe, expect, it } from 'vitest';
import { flush } from 'solid-js';
import { create_pipeline_controller } from './pipeline';
import { BUILTIN_SOURCE_ID, object_type_registry } from './object-type';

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
            x: 100 - 228 / 2,
            y: 100 - 108 / 2,
        });
    });

    it('numbers repeated object labels', () => {
        const controller = create_controller();
        const first = add(controller, 'map', 300, 0)!;
        const second = add(controller, 'map', 900, 300)!;

        expect(first.label).toBe('Map Fields 1');
        expect(second.label).toBe('Map Fields 2');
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
