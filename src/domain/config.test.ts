import { describe, expect, it } from 'vitest';
import { parse as parse_yaml } from 'yaml';
import { config_to_json, config_to_yaml, generate_config, parse_pipeline_config } from './config';
import { make_edge, make_node, make_type } from '../test/factories';

const source_type = make_type({
    type: 'source',
    inputs: { min: 0, max: 0 },
    outputs: { min: 0, max: 1 },
});

const map_type = make_type({
    type: 'map',
    required: [{ name: 'expression', type: 'text' }],
    optional: [{ name: 'meta', type: 'json' }],
});

const sink_type = make_type({
    type: 'sink',
    inputs: { min: 0, max: 1 },
    outputs: { min: 0, max: 0 },
});

function make_graph() {
    const source = make_node('source-1', source_type, { x: 0, y: 0 }, {});
    const middle = make_node(
        'map-1',
        map_type,
        { x: 300, y: 0 },
        { expression: 'item.id', meta: '{"ok":true}' },
    );
    const sink = make_node('sink-1', sink_type, { x: 600, y: 0 }, {});
    const edges = [make_edge('source-1', 'map-1'), make_edge('map-1', 'sink-1')];

    return { source, middle, sink, edges };
}

describe('generate_config', () => {
    it('includes the pipeline envelope', () => {
        const { middle, source, sink, edges } = make_graph();
        const config = generate_config('My pipeline', [middle, sink, source], edges);

        expect(config.name).toBe('My pipeline');
        expect(config.version).toBe(1);
        expect(config.entry).toBe('builtin.source');
        expect(config.exit).toBe('builtin.sink');
    });

    it('orders nodes topologically', () => {
        const { middle, source, sink, edges } = make_graph();
        const config = generate_config('My pipeline', [sink, source, middle], edges);

        expect(config.nodes.map((node) => node.id)).toEqual(['source-1', 'map-1', 'sink-1']);
    });

    it('keeps isolated nodes in the output', () => {
        const { middle, source, sink, edges } = make_graph();
        const isolated = make_node('isolated', map_type, { x: 0, y: 400 }, {});
        const config = generate_config('My pipeline', [source, middle, sink, isolated], edges);

        expect(config.nodes.map((node) => node.id)).toContain('isolated');
    });

    it('serializes only declared fields', () => {
        const { middle, source, sink, edges } = make_graph();
        const config = generate_config('My pipeline', [source, middle, sink], edges);
        const map = config.nodes.find((node) => node.id === 'map-1');

        expect(map).toEqual({
            id: 'map-1',
            type: 'map',
            label: 'map-1',
            properties: {
                expression: 'item.id',
                meta: { ok: true },
            },
        });
    });

    it('copies edges verbatim', () => {
        const { middle, source, sink, edges } = make_graph();
        const config = generate_config('My pipeline', [source, middle, sink], edges);

        expect(config.edges).toEqual([
            { from: 'source-1', to: 'map-1' },
            { from: 'map-1', to: 'sink-1' },
        ]);
    });

    it('handles an empty graph', () => {
        const config = generate_config('Empty', [], []);

        expect(config.nodes).toEqual([]);
        expect(config.edges).toEqual([]);
    });

    it('does not mutate the nodes', () => {
        const { middle, source, sink, edges } = make_graph();
        generate_config('My pipeline', [source, middle, sink], edges);

        expect(source.position).toEqual({ x: 0, y: 0 });
        expect(middle.properties.expression).toBe('item.id');
    });
});

describe('config serialization', () => {
    function sample_config() {
        const { middle, source, sink, edges } = make_graph();
        return generate_config('My pipeline', [source, middle, sink], edges);
    }

    it('serializes YAML that parses back to the same data', () => {
        const config = sample_config();
        const parsed = parse_yaml(config_to_yaml(config));

        expect(parsed).toEqual(config);
    });

    it('uses four-space YAML indentation', () => {
        const yaml = config_to_yaml(sample_config());

        expect(yaml).toContain('\n    - id: source-1');
        expect(yaml).toContain('\n          expression: item.id');
    });

    it('serializes JSON that round-trips', () => {
        const config = sample_config();
        const parsed = JSON.parse(config_to_json(config));

        expect(parsed).toEqual(config);
    });

    it('formats JSON with four spaces', () => {
        expect(config_to_json(sample_config())).toContain('\n    "name": "My pipeline"');
    });
});

describe('parse_pipeline_config', () => {
    function sample_config() {
        const { middle, source, sink, edges } = make_graph();
        return generate_config('My pipeline', [source, middle, sink], edges);
    }

    it('parses exported YAML back into the configuration', () => {
        const config = sample_config();

        expect(parse_pipeline_config(config_to_yaml(config), 'pipeline.yaml')).toEqual(config);
    });

    it('parses exported JSON', () => {
        const config = sample_config();

        expect(parse_pipeline_config(config_to_json(config))).toEqual(config);
    });

    it('fills optional envelope and label fields', () => {
        const config = parse_pipeline_config(
            `
nodes:
    - id: first
      type: source
edges: []
`,
            'minimal.yaml',
        );

        expect(config).toEqual({
            name: 'Imported pipeline',
            version: 1,
            entry: 'builtin.source',
            exit: 'builtin.sink',
            nodes: [{ id: 'first', type: 'source', label: 'first', properties: {} }],
            edges: [],
        });
    });

    it('rejects malformed documents', () => {
        expect(() => parse_pipeline_config('nodes: [', 'broken.yaml')).toThrow(
            'Could not parse pipeline broken.yaml',
        );
        expect(() => parse_pipeline_config('[]', 'list.yaml')).toThrow('must be a mapping');
        expect(() => parse_pipeline_config('version: 1', 'empty.yaml')).toThrow(
            'must define a "nodes" array',
        );
        expect(() => parse_pipeline_config('version: 1\nnodes: []', 'edges.yaml')).toThrow(
            'must define an "edges" array',
        );
    });

    it('rejects duplicate ids and dangling edges', () => {
        expect(() =>
            parse_pipeline_config(
                `
nodes:
    - id: same
      type: source
    - id: same
      type: sink
edges: []
`,
                'duplicate.yaml',
            ),
        ).toThrow('Duplicate node id "same"');

        expect(() =>
            parse_pipeline_config(
                `
nodes:
    - id: first
      type: source
edges:
    - from: first
      to: missing
`,
                'dangling.yaml',
            ),
        ).toThrow('references a missing node');
    });
});
