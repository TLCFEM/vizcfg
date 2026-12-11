import { describe, expect, it } from 'vitest';
import { parse as parse_yaml } from 'yaml';
import {
    EXPORT_FORMATS,
    config_to_json,
    config_to_yaml,
    generate_config,
    generate_nested_config,
    nested_config_to_yaml,
    parse_pipeline_config,
} from '../../src/domain/config';
import { make_edge, make_node, make_type } from '../support/factories';
import { ObjectTypeRegistry, parse_pipeline_schema } from '../../src/domain/object-type';
import pal_schema_source from '../../src/examples/pal-schema.yaml?raw';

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

    it('rejects unsupported versions', () => {
        expect(() => parse_pipeline_config('version: 2\nnodes: []\nedges: []', 'v2.yaml')).toThrow(
            'Pipeline v2.yaml must use version 1.',
        );
    });

    it('rejects nodes that are not mappings', () => {
        expect(() =>
            parse_pipeline_config('nodes:\n    - just-a-string\nedges: []', 'nodes.yaml'),
        ).toThrow('Node 1 in nodes.yaml must be an object.');
    });

    it('rejects nodes without an id or type', () => {
        expect(() =>
            parse_pipeline_config('nodes:\n    - type: map\nedges: []', 'id.yaml'),
        ).toThrow('Pipeline id.yaml needs a non-empty "id".');
        expect(() =>
            parse_pipeline_config('nodes:\n    - id: map-1\nedges: []', 'type.yaml'),
        ).toThrow('Pipeline type.yaml needs a non-empty "type".');
    });

    it('rejects non-mapping node properties', () => {
        expect(() =>
            parse_pipeline_config(
                'nodes:\n    - id: map-1\n      type: map\n      properties: nope\nedges: []',
                'props.yaml',
            ),
        ).toThrow('Properties of node "map-1" in props.yaml must be an object.');
    });

    it('rejects edges that are not mappings', () => {
        expect(() =>
            parse_pipeline_config(
                'nodes:\n    - id: a\n      type: map\nedges:\n    - nope',
                'edges.yaml',
            ),
        ).toThrow('Edge 1 in edges.yaml must be an object.');
    });

    it('rejects edges without endpoints', () => {
        expect(() =>
            parse_pipeline_config(
                'nodes:\n    - id: a\n      type: map\nedges:\n    - to: a',
                'from.yaml',
            ),
        ).toThrow('Pipeline from.yaml needs a non-empty "from".');
        expect(() =>
            parse_pipeline_config(
                'nodes:\n    - id: a\n      type: map\nedges:\n    - from: a',
                'to.yaml',
            ),
        ).toThrow('Pipeline to.yaml needs a non-empty "to".');
    });

    it('trims labels and falls back to the id for blank ones', () => {
        const config = parse_pipeline_config(
            `
nodes:
    - id: first
      type: map
      label: '  First  '
    - id: second
      type: map
      label: '   '
edges: []
`,
        );

        expect(config.nodes.map((node) => node.label)).toEqual(['First', 'second']);
    });

    it('rejects edges that link a node to itself', () => {
        expect(() =>
            parse_pipeline_config(
                `
nodes:
    - id: loop
      type: map
edges:
    - from: loop
      to: loop
`,
                'self.yaml',
            ),
        ).toThrow('Edge loop -> loop in self.yaml links a node to itself.');
    });

    it('rejects duplicate edges', () => {
        expect(() =>
            parse_pipeline_config(
                `
nodes:
    - id: a
      type: map
    - id: b
      type: map
edges:
    - from: a
      to: b
    - from: a
      to: b
`,
                'dupe.yaml',
            ),
        ).toThrow('Duplicate edge a -> b in dupe.yaml.');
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

describe('export formats', () => {
    it('names the graph and nested modes without vendor-specific labels', () => {
        expect(EXPORT_FORMATS.map((option) => option.id)).toEqual(['graph', 'nested']);
        expect(EXPORT_FORMATS.map((option) => option.label)).toEqual(['Graph', 'Nested']);
    });
});

describe('generate_nested_config', () => {
    const source_type = make_type({
        type: 'source',
        export: {
            path: 'search_orchestrator.dedispersion.input_stream',
            properties: {
                format: null,
                apply_scloffs: 'psrfits.apply_scloffs',
            },
        },
        required: [
            { name: 'block_size', type: 'number' },
            { name: 'format', type: 'select' },
        ],
        optional: [{ name: 'apply_scloffs', type: 'boolean' }],
        inputs: { min: 0, max: 0 },
        outputs: { min: 0, max: 1 },
    });

    const transform_type = make_type({
        type: 'transform',
        export: {
            path: 'search_orchestrator.tdr',
            properties: {
                implementation: 'implementation.type',
                budget: { path: 'limits.bytes', multiply: 1048576 },
            },
        },
        required: [
            { name: 'implementation', type: 'string' },
            { name: 'budget', type: 'number' },
        ],
    });

    it('maps object paths and property destinations', () => {
        const source = make_node(
            'source-1',
            source_type,
            { x: 0, y: 0 },
            {
                block_size: 65536,
                format: 'psrfits',
                apply_scloffs: false,
            },
        );
        const transform = make_node(
            'transform-1',
            transform_type,
            { x: 200, y: 0 },
            {
                implementation: 'cpu_dedisp',
                budget: 4,
            },
        );

        const config = generate_nested_config([source, transform], []);

        expect(config).toEqual({
            search_orchestrator: {
                dedispersion: {
                    input_stream: {
                        block_size: 65536,
                        psrfits: { apply_scloffs: false },
                    },
                },
                tdr: {
                    implementation: { type: 'cpu_dedisp' },
                    limits: { bytes: 4194304 },
                },
            },
        });
    });

    it('falls back to a type-named section and keeps duplicate instances', () => {
        const first = make_node('map-1', map_type, { x: 0, y: 0 }, { expression: 'first' });
        const second = make_node('map-2', map_type, { x: 200, y: 0 }, { expression: 'second' });

        expect(generate_nested_config([first, second], [])).toEqual({
            map: [{ expression: 'first' }, { expression: 'second' }],
        });
    });

    it('skips built-in endpoints and omitted types', () => {
        const builtin = make_node(
            'source',
            make_type({
                type: 'builtin.source',
                builtin: true,
                inputs: { min: 0, max: 0 },
                outputs: { min: 0, max: 1 },
            }),
        );
        const omitted = make_node(
            'sink',
            make_type({
                type: 'candidate_sink',
                export: { omit: true },
            }),
            { x: 100, y: 0 },
            { expression: 'ignored' },
        );

        expect(generate_nested_config([builtin, omitted], [])).toEqual({});
    });

    it('merges a section that a child path created first', () => {
        const child_type = make_type({
            type: 'child',
            export: {
                path: 'section.leaf',
                properties: {
                    shared: 'shared.from_child',
                    child_only: 'child_only',
                },
            },
            optional: [
                { name: 'shared', type: 'string' },
                { name: 'child_only', type: 'string' },
            ],
        });
        const owner_type = make_type({
            type: 'owner',
            export: {
                path: 'section',
                properties: {
                    leaf: 'leaf.from_owner',
                    owner_only: 'owner_only',
                },
            },
            optional: [
                { name: 'leaf', type: 'string' },
                { name: 'owner_only', type: 'string' },
            ],
        });

        const child = make_node(
            'child-1',
            child_type,
            { x: 0, y: 0 },
            {
                shared: 'child',
                child_only: 'only child',
            },
        );
        const owner = make_node(
            'owner-1',
            owner_type,
            { x: 100, y: 0 },
            {
                leaf: 'owner',
                owner_only: 'only owner',
            },
        );

        expect(generate_nested_config([child, owner], [])).toEqual({
            section: {
                leaf: {
                    shared: { from_child: 'child' },
                    child_only: 'only child',
                    from_owner: 'owner',
                },
                owner_only: 'only owner',
            },
        });
    });

    it('turns a second owner of the same exact path into a list', () => {
        const owner_type = make_type({
            type: 'owner',
            export: { path: 'section' },
            optional: [{ name: 'name', type: 'string' }],
        });
        const first = make_node('owner-1', owner_type, { x: 0, y: 0 }, { name: 'first' });
        const second = make_node('owner-2', owner_type, { x: 100, y: 0 }, { name: 'second' });
        const third = make_node('owner-3', owner_type, { x: 200, y: 0 }, { name: 'third' });

        expect(generate_nested_config([first, second, third], [])).toEqual({
            section: [{ name: 'first' }, { name: 'second' }, { name: 'third' }],
        });
    });

    it('treats prototype-like path segments as ordinary keys', () => {
        const child_type = make_type({
            type: 'child',
            export: {
                path: '__proto__.leaf',
                properties: { child_value: 'child_value' },
            },
            optional: [{ name: 'child_value', type: 'string' }],
        });
        const owner_type = make_type({
            type: 'owner',
            export: {
                path: '__proto__',
                properties: { owner_value: 'owner_value' },
            },
            optional: [{ name: 'owner_value', type: 'string' }],
        });
        const child = make_node(
            'child-1',
            child_type,
            { x: 0, y: 0 },
            {
                child_value: 'child',
            },
        );
        const owner = make_node(
            'owner-1',
            owner_type,
            { x: 100, y: 0 },
            {
                owner_value: 'owner',
            },
        );

        const config = generate_nested_config([child, owner], []);
        const own = Object.getOwnPropertyDescriptor(config, '__proto__');

        // Nothing leaked into the shared prototype.
        expect(Object.prototype).not.toHaveProperty('leaf');
        expect(Object.prototype).not.toHaveProperty('owner_value');
        expect(Object.getPrototypeOf(config)).toBe(Object.prototype);

        expect(own).toBeDefined();
        expect(own!.value).toEqual({
            leaf: { child_value: 'child' },
            owner_value: 'owner',
        });
    });

    it('keeps a list when a child path is written under it later', () => {
        const owner_type = make_type({
            type: 'owner',
            export: { path: 'section' },
            optional: [{ name: 'name', type: 'string' }],
        });
        const child_type = make_type({
            type: 'child',
            export: { path: 'section.leaf' },
            optional: [{ name: 'name', type: 'string' }],
        });
        const first = make_node('owner-1', owner_type, { x: 0, y: 0 }, { name: 'first' });
        const second = make_node('owner-2', owner_type, { x: 100, y: 0 }, { name: 'second' });
        const child = make_node('child-1', child_type, { x: 200, y: 0 }, { name: 'child' });

        expect(generate_nested_config([first, second, child], [])).toEqual({
            section: [{ name: 'first' }, { name: 'second' }, { leaf: { name: 'child' } }],
        });
    });

    it('serializes nested YAML with four-space indentation', () => {
        const source = make_node(
            'source-1',
            source_type,
            { x: 0, y: 0 },
            {
                block_size: 65536,
                apply_scloffs: true,
            },
        );

        const yaml = nested_config_to_yaml(generate_nested_config([source], []));
        const parsed = parse_yaml(yaml);

        expect(yaml).toContain('\n    dedispersion:');
        expect(yaml).toContain('\n        input_stream:');
        expect(parsed).toEqual({
            search_orchestrator: {
                dedispersion: {
                    input_stream: {
                        block_size: 65536,
                        psrfits: { apply_scloffs: true },
                    },
                },
            },
        });
    });
});

describe('nested export with the PAL schema', () => {
    const registry = new ObjectTypeRegistry(parse_pipeline_schema(pal_schema_source));

    function pal_node(id: string, type: string) {
        const object_type = registry.require(type);
        return make_node(id, object_type, { x: 0, y: 0 }, object_type.create_default_properties());
    }

    it('writes the nested orchestrator sections used by existing configs', () => {
        const nodes = [
            pal_node('orchestrator', 'search_orchestrator'),
            pal_node('input', 'input_stream'),
            pal_node('dedispersion', 'dedispersion'),
            pal_node('aggregator', 'dm_trial_aggregator'),
            pal_node('tdr', 'tdr_pipeline'),
            pal_node('fft', 'fft'),
            pal_node('resampler', 'resampler'),
            pal_node('spectrum', 'spectrum_former'),
            pal_node('harmonics', 'harmonic_sum'),
            pal_node('peak', 'peak_finder'),
            pal_node('fold', 'harmonic_fold_distiller'),
            pal_node('dm', 'dm_resamp_distiller'),
            pal_node('candidates', 'candidate_sink'),
        ];

        const config = generate_nested_config(nodes, []);

        expect(config).toMatchObject({
            search_orchestrator: {
                allow_incomplete_segments: true,
                aggregator: {
                    store_type: 'ram',
                    fast_storage_path: './dm_trials.dat',
                    max_ram_bytes: 4294967296,
                },
                dedispersion: {
                    input_stream: {
                        block_size: 524288,
                        psrfits: {
                            apply_scloffs: true,
                            apply_channel_weights: true,
                        },
                    },
                    dedispersion: {
                        implementation: { type: 'libdedisp_dedisp' },
                        streaming: true,
                        dm_range: { start: 0, stop: 100, step: 0.5 },
                    },
                },
                tdr: {
                    backend: 'cuda',
                    dm_batch_size: 32,
                    fft: { implementation: { type: 'cufft' } },
                    resampler: {
                        implementation: { type: 'cuda_resampler' },
                        interpolation: 'nearest',
                    },
                    spectrum_former: {
                        implementation: { type: 'cuda_spectrum_former' },
                        mode: 'max',
                    },
                    harmonic_sum: {
                        implementation: { type: 'cuda_hsum_brute_force' },
                        nh: 4,
                    },
                    peak_finder: {
                        implementation: { type: 'cuda_peak_finder' },
                        threshold: { strategy: 'gamma_far' },
                    },
                    harmonic_fold_distiller: {
                        implementation: { type: 'cpu_harmonic_fold_distiller' },
                    },
                    dm_resamp_distiller: {
                        implementation: { type: 'cpu_dm_resamp_distiller' },
                    },
                },
            },
        });

        const orchestrator = config.search_orchestrator as Record<string, unknown>;
        expect(orchestrator.candidate_sink).toBeUndefined();
        expect((orchestrator.tdr as Record<string, unknown>).fft).not.toHaveProperty('normalize');
    });
});
