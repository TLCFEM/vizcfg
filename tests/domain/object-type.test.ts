import { describe, expect, it } from 'vitest';
import {
    BUILTIN_SINK_ID,
    BUILTIN_SOURCE_ID,
    ObjectTypeRegistry,
    condition_allows,
    create_object_type,
    load_pipeline_schema,
    object_type_registry,
    parse_pipeline_schema,
    pipeline_schema,
    type ObjectTypeSchema,
} from '../../src/domain/object-type';

function make_schema(overrides: Partial<ObjectTypeSchema> = {}): ObjectTypeSchema {
    return {
        type: 'test',
        name: 'Test',
        description: 'A test object.',
        inputs: { min: 0, max: 1 },
        outputs: { min: 0, max: 1 },
        ...overrides,
    };
}

describe('ObjectType roles and slots', () => {
    it('derives a source from missing input capacity', () => {
        const object_type = create_object_type(
            make_schema({ inputs: { min: 0, max: 0 }, outputs: { min: 0, max: 1 } }),
        );

        expect(object_type.role).toBe('source');
        expect(object_type.accepts_input).toBe(false);
        expect(object_type.accepts_output).toBe(true);
    });

    it('derives a sink from missing output capacity', () => {
        const object_type = create_object_type(
            make_schema({ inputs: { min: 1, max: 1 }, outputs: { min: 0, max: 0 } }),
        );

        expect(object_type.role).toBe('sink');
        expect(object_type.accepts_input).toBe(true);
        expect(object_type.accepts_output).toBe(false);
    });

    it('derives a transform when both directions are available', () => {
        const object_type = create_object_type(make_schema());

        expect(object_type.role).toBe('transform');
        expect(object_type.accepts_input).toBe(true);
        expect(object_type.accepts_output).toBe(true);
    });

    it('defaults a missing slot bound to zero minimum and one maximum', () => {
        const object_type = create_object_type(make_schema({ inputs: {}, outputs: { min: 2 } }));

        expect(object_type.min_inputs).toBe(0);
        expect(object_type.max_inputs).toBe(1);
        expect(object_type.min_outputs).toBe(2);
        expect(object_type.max_outputs).toBe(1);
    });

    it('normalizes slot bounds by truncating and clamping negatives', () => {
        const object_type = create_object_type(
            make_schema({
                inputs: { min: -2, max: 3.9 },
                outputs: { min: 1, max: 2.2 },
            }),
        );

        expect(object_type.min_inputs).toBe(0);
        expect(object_type.max_inputs).toBe(3);
        expect(object_type.min_outputs).toBe(1);
        expect(object_type.max_outputs).toBe(2);
    });

    it('falls back to the default icon and colour', () => {
        const object_type = create_object_type(make_schema());

        expect(object_type.icon).toBe('◆');
        expect(object_type.color).toBe('#7dd3fc');
    });

    it('keeps an explicit icon and colour', () => {
        const object_type = create_object_type(make_schema({ icon: 'λ', color: '#123456' }));

        expect(object_type.icon).toBe('λ');
        expect(object_type.color).toBe('#123456');
    });

    it('describes flattened and ranged slot capacities', () => {
        const object_type = create_object_type(
            make_schema({
                inputs: { min: 1, max: 1 },
                outputs: { min: 2, max: 3 },
            }),
        );

        expect(object_type.slot_summary).toBe('1 input · 2–3 outputs');
    });

    it('describes objects without sockets', () => {
        expect(
            create_object_type(
                make_schema({ inputs: { min: 0, max: 0 }, outputs: { min: 0, max: 1 } }),
            ).slot_summary,
        ).toBe('no inputs · 0–1 outputs');
    });

    it('distinguishes single-slot and multi-slot capacities', () => {
        const single = create_object_type(
            make_schema({ inputs: { min: 1, max: 1 }, outputs: { min: 1, max: 1 } }),
        );
        const multi = create_object_type(
            make_schema({ inputs: { min: 1, max: 2 }, outputs: { min: 0, max: 3 } }),
        );

        expect(single.is_multi_slot).toBe(false);
        expect(single.slot_badge).toBe('1→1');
        expect(multi.is_multi_slot).toBe(true);
        expect(multi.slot_badge).toBe('2→3');
    });
});

describe('ObjectType conditions', () => {
    it('accepts every object type when a condition is omitted', () => {
        const object_type = create_object_type(make_schema());

        expect(object_type.precondition).toEqual(['*']);
        expect(object_type.postcondition).toEqual(['*']);
        expect(object_type.accepts_precondition('fft')).toBe(true);
        expect(object_type.accepts_postcondition('fft')).toBe(true);
    });

    it('allows only the explicitly named types', () => {
        const object_type = create_object_type(
            make_schema({
                precondition: ['dedispersion', 'fft'],
                postcondition: ['map'],
            }),
        );

        expect(object_type.accepts_precondition('dedispersion')).toBe(true);
        expect(object_type.accepts_precondition('fft')).toBe(true);
        expect(object_type.accepts_precondition('input_stream')).toBe(false);
        expect(object_type.accepts_postcondition('map')).toBe(true);
        expect(object_type.accepts_postcondition('filter')).toBe(false);
    });

    it('uses the wildcard with exclusions', () => {
        const object_type = create_object_type(
            make_schema({
                precondition: ['*', '~fft'],
                postcondition: ['*', '~fft'],
            }),
        );

        expect(object_type.accepts_precondition('dedispersion')).toBe(true);
        expect(object_type.accepts_precondition('fft')).toBe(false);
        expect(object_type.accepts_postcondition('spectrum_former')).toBe(true);
        expect(object_type.accepts_postcondition('fft')).toBe(false);
    });

    it('treats a list of exclusions as everything except those types', () => {
        expect(condition_allows(['~fft'], 'map')).toBe(true);
        expect(condition_allows(['~fft'], 'fft')).toBe(false);
        expect(condition_allows(['~*'], 'map')).toBe(false);
        expect(condition_allows([], 'map')).toBe(false);
    });

    it('freezes condition lists and trims entries', () => {
        const object_type = create_object_type(make_schema({ precondition: [' * ', ' fft ', ''] }));

        expect(object_type.precondition).toEqual(['*', 'fft']);
        expect(Object.isFrozen(object_type.precondition)).toBe(true);
    });
});

describe('ObjectType properties', () => {
    const object_type = create_object_type(
        make_schema({
            required: [
                { name: 'expression', type: 'text' },
                { name: 'count', type: 'number' },
            ],
            optional: [
                { name: 'pretty', label: 'Pretty print', type: 'boolean', default: true },
                { name: 'headers', type: 'json', default: '{}' },
                { name: 'note', type: 'string' },
            ],
        }),
    );

    it('marks required and optional fields and defaults labels to names', () => {
        expect(object_type.required_properties.map((property) => property.name)).toEqual([
            'expression',
            'count',
        ]);
        expect(object_type.optional_properties.map((property) => property.name)).toEqual([
            'pretty',
            'headers',
            'note',
        ]);
        expect(object_type.required_properties[0].label).toBe('expression');
        expect(object_type.required_properties[0].required).toBe(true);
        expect(object_type.optional_properties[0].label).toBe('Pretty print');
        expect(object_type.optional_properties[0].required).toBe(false);
    });

    it('exposes declared fields in required-then-optional order', () => {
        expect(object_type.properties.map((property) => property.name)).toEqual([
            'expression',
            'count',
            'pretty',
            'headers',
            'note',
        ]);
    });

    it('looks fields up by name', () => {
        expect(object_type.property('pretty')?.type).toBe('boolean');
        expect(object_type.property('missing')).toBeUndefined();
    });

    it('freezes property lists and definitions', () => {
        expect(Object.isFrozen(object_type.properties)).toBe(true);
        expect(Object.isFrozen(object_type.required_properties)).toBe(true);
        expect(Object.isFrozen(object_type.optional_properties[0])).toBe(true);
    });

    it('creates defaults and required placeholders', () => {
        expect(object_type.create_default_properties()).toEqual({
            expression: '',
            count: 0,
            pretty: true,
            headers: '{}',
        });
    });

    it('copies defaults so edits cannot mutate the schema', () => {
        const first = object_type.create_default_properties();
        const second = object_type.create_default_properties();

        first.headers = '{"changed":true}';

        expect(second.headers).toBe('{}');
    });

    it('coerces numbers and boolean values', () => {
        const count = object_type.property('count')!;
        const pretty = object_type.property('pretty')!;

        expect(object_type.coerce_value(count, '42')).toBe(42);
        expect(object_type.coerce_value(count, ' 3.5 ')).toBe(3.5);
        expect(object_type.coerce_value(count, '')).toBeUndefined();
        expect(object_type.coerce_value(count, '   ')).toBeUndefined();
        expect(object_type.coerce_value(count, null)).toBeUndefined();
        expect(object_type.coerce_value(count, 'not-a-number')).toBe('not-a-number');
        expect(object_type.coerce_value(pretty, 0)).toBe(false);
        expect(object_type.coerce_value(pretty, 1)).toBe(true);
        expect(object_type.coerce_value(pretty, 'false')).toBe(false);
        expect(object_type.coerce_value(pretty, 'true')).toBe(true);
    });

    it('passes strings through untouched', () => {
        const expression = object_type.property('expression')!;

        expect(object_type.coerce_value(expression, 'item.id')).toBe('item.id');
    });
});

describe('ObjectType validation', () => {
    it('reports missing required values using the label', () => {
        const object_type = create_object_type(
            make_schema({
                required: [{ name: 'url', label: 'URL', type: 'string' }],
                optional: [],
            }),
        );

        expect(object_type.validate({})).toEqual([{ key: 'url', message: 'URL is required.' }]);
        expect(object_type.validate({ url: '   ' })).toEqual([
            { key: 'url', message: 'URL is required.' },
        ]);
        expect(object_type.validate({ url: ' https://example.com ' })).toEqual([]);
    });

    it('accepts a complete value set', () => {
        const object_type = create_object_type(
            make_schema({
                required: [
                    { name: 'url', type: 'string' },
                    { name: 'count', type: 'number', min: 1, max: 10 },
                ],
                optional: [
                    { name: 'mode', type: 'select', options: ['a', 'b'] },
                    { name: 'meta', type: 'json' },
                ],
            }),
        );

        expect(
            object_type.validate({
                url: 'https://example.com',
                count: 5,
                mode: 'a',
                meta: '{"ok":true}',
            }),
        ).toEqual([]);
    });

    it('rejects numbers outside their bounds', () => {
        const object_type = create_object_type(
            make_schema({
                optional: [{ name: 'count', type: 'number', min: 1, max: 10 }],
            }),
        );

        expect(object_type.validate({ count: 0 })).toEqual([
            { key: 'count', message: 'Must be at least 1.' },
        ]);
        expect(object_type.validate({ count: 11 })).toEqual([
            { key: 'count', message: 'Must be at most 10.' },
        ]);
    });

    it('rejects non-numeric numbers', () => {
        const object_type = create_object_type(
            make_schema({ optional: [{ name: 'count', type: 'number' }] }),
        );

        expect(object_type.validate({ count: 'abc' })).toEqual([
            { key: 'count', message: 'Enter a valid number.' },
        ]);
    });

    it('rejects malformed JSON', () => {
        const object_type = create_object_type(
            make_schema({ optional: [{ name: 'meta', type: 'json' }] }),
        );

        expect(object_type.validate({ meta: '{oops' })).toEqual([
            { key: 'meta', message: 'Enter valid JSON.' },
        ]);
        expect(object_type.validate({ meta: '[]' })).toEqual([]);
    });

    it('accepts JSON values that are already parsed', () => {
        const object_type = create_object_type(
            make_schema({ optional: [{ name: 'meta', type: 'json' }] }),
        );

        expect(object_type.validate({ meta: { ok: true } })).toEqual([]);
        expect(object_type.validate({ meta: [1, 2, 3] })).toEqual([]);
    });

    it('rejects select values outside the declared options', () => {
        const object_type = create_object_type(
            make_schema({
                optional: [{ name: 'mode', type: 'select', options: ['fast', 'slow'] }],
            }),
        );

        expect(object_type.validate({ mode: 'medium' })).toEqual([
            { key: 'mode', message: 'Choose one of: fast, slow.' },
        ]);
        expect(object_type.validate({ mode: 'fast' })).toEqual([]);
    });

    it('ignores empty optional fields', () => {
        const object_type = create_object_type(
            make_schema({
                optional: [
                    { name: 'count', type: 'number', min: 1 },
                    { name: 'meta', type: 'json' },
                    { name: 'mode', type: 'select', options: ['a'] },
                ],
            }),
        );

        expect(object_type.validate({ count: '', meta: null, mode: undefined })).toEqual([]);
    });

    it('validates only the declared slot ranges', () => {
        const object_type = create_object_type(
            make_schema({
                inputs: { min: 2, max: 3 },
                outputs: { min: 1, max: 1 },
            }),
        );

        expect(object_type.validate_ports(2, 1)).toEqual([]);
        expect(object_type.validate_ports(1, 0)).toEqual([
            { key: 'inputs', message: 'Needs at least 2 input links (has 1).' },
            { key: 'outputs', message: 'Needs at least 1 output link (has 0).' },
        ]);
        expect(object_type.validate_ports(4, 2)).toEqual([
            { key: 'inputs', message: 'Allows at most 3 input links (has 4).' },
            { key: 'outputs', message: 'Allows at most 1 output link (has 2).' },
        ]);
    });
});

describe('schema validation', () => {
    function register(schema: ObjectTypeSchema): ObjectTypeRegistry {
        return new ObjectTypeRegistry({ objects: [schema] }, []);
    }

    it('requires a type and a name', () => {
        expect(() => register(make_schema({ type: '' }))).toThrow(
            'Object definitions require a type and a name.',
        );
        expect(() => register(make_schema({ name: '' }))).toThrow(
            'Object definitions require a type and a name.',
        );
    });

    it('requires a description', () => {
        expect(() => register(make_schema({ description: '' }))).toThrow(
            'Object type "test" must declare a description.',
        );
        expect(() => register(make_schema({ description: '   ' }))).toThrow(
            'Object type "test" must declare a description.',
        );
    });

    it('requires both slot declarations', () => {
        expect(() => register(make_schema({ inputs: undefined as never }))).toThrow(
            'Object type "test" must declare inputs and outputs.',
        );
    });

    it('rejects inverted slot ranges', () => {
        expect(() => register(make_schema({ inputs: { min: 2, max: 1 } }))).toThrow(
            'Object type "test" has inputs.min greater than inputs.max.',
        );
        expect(() => register(make_schema({ outputs: { min: 2, max: 1 } }))).toThrow(
            'Object type "test" has outputs.min greater than outputs.max.',
        );
    });

    it('rejects malformed slot declarations', () => {
        expect(() => register(make_schema({ inputs: 'two' as never }))).toThrow(
            'Object type "test" inputs must be a non-negative number or a slot range.',
        );
        expect(() => register(make_schema({ inputs: { min: -1 } }))).toThrow(
            'Object type "test" inputs.min must be a non-negative number.',
        );
        expect(() => register(make_schema({ outputs: { max: Number.NaN } }))).toThrow(
            'Object type "test" outputs.max must be a non-negative number.',
        );
        expect(() => register(make_schema({ outputs: { max: '2' as unknown as number } }))).toThrow(
            'Object type "test" outputs.max must be a non-negative number.',
        );
    });

    it('accepts numeric slot shorthand through the registry', () => {
        const registry = register(
            make_schema({
                inputs: 2 as unknown as ObjectTypeSchema['inputs'],
                outputs: 0 as unknown as ObjectTypeSchema['outputs'],
            }),
        );
        const object_type = registry.require('test');

        expect(object_type.max_inputs).toBe(2);
        expect(object_type.max_outputs).toBe(0);
        expect(object_type.role).toBe('sink');
    });

    it('rejects an object without any socket', () => {
        expect(() => register(make_schema({ inputs: { max: 0 }, outputs: { max: 0 } }))).toThrow(
            'Object type "test" must expose an input or an output slot.',
        );
    });

    it('rejects malformed conditions', () => {
        expect(() => register(make_schema({ precondition: 'fft' as never }))).toThrow(
            'Object type "test" precondition must be a list of object type names.',
        );
        expect(() => register(make_schema({ postcondition: [''] }))).toThrow(
            'Object type "test" postcondition entries must be non-empty object type names.',
        );
        expect(() => register(make_schema({ precondition: ['~'] }))).toThrow(
            'Object type "test" precondition exclusion must name an object type.',
        );
    });

    it('rejects conditions that reference unknown object types', () => {
        expect(() => register(make_schema({ type: 'alpha', precondition: ['missing'] }))).toThrow(
            'Object type "alpha" precondition references unknown object type "missing".',
        );
        expect(() => register(make_schema({ type: 'alpha', postcondition: ['~missing'] }))).toThrow(
            'Object type "alpha" postcondition references unknown object type "missing".',
        );
    });

    it('accepts conditions that reference registered or built-in types', () => {
        const registry = new ObjectTypeRegistry(
            {
                objects: [
                    make_schema({
                        type: 'alpha',
                        precondition: ['*', '~beta', BUILTIN_SOURCE_ID],
                        postcondition: [BUILTIN_SINK_ID],
                    }),
                    make_schema({ type: 'beta' }),
                ],
            },
            [
                make_schema({
                    type: BUILTIN_SOURCE_ID,
                    name: 'Source',
                    description: 'Entry.',
                    inputs: { max: 0 },
                    outputs: { max: 1 },
                }),
                make_schema({
                    type: BUILTIN_SINK_ID,
                    name: 'Sink',
                    description: 'Exit.',
                    inputs: { max: 1 },
                    outputs: { max: 0 },
                }),
            ],
        );

        expect(registry.require('alpha').precondition).toEqual(['*', '~beta', BUILTIN_SOURCE_ID]);
    });

    it('rejects fields without a name or type', () => {
        expect(() => register(make_schema({ required: [{ name: '', type: 'string' }] }))).toThrow(
            'Invalid required field in object type "test": name and type are required.',
        );
        expect(() =>
            register(make_schema({ optional: [{ name: 'x', type: '' as never }] })),
        ).toThrow('Invalid optional field in object type "test": name and type are required.');
    });

    it('rejects unknown field types', () => {
        expect(() =>
            register(make_schema({ optional: [{ name: 'x', type: 'date' as never }] })),
        ).toThrow('Unknown field type "date" in object type "test".');
    });

    it('rejects duplicate field names across both lists', () => {
        expect(() =>
            register(
                make_schema({
                    required: [{ name: 'x', type: 'string' }],
                    optional: [{ name: 'x', type: 'number' }],
                }),
            ),
        ).toThrow('Duplicate field "x" in object type "test".');
    });

    it('normalizes nested export paths and property mappings', () => {
        const object_type = create_object_type(
            make_schema({
                export: {
                    path: 'search_orchestrator.tdr',
                    properties: {
                        implementation: 'implementation.type',
                        budget: { path: 'limits.bytes', multiply: 1048576 },
                        ignored: null,
                    },
                },
            }),
        );

        expect(object_type.export_path).toEqual(['search_orchestrator', 'tdr']);
        expect(object_type.export_properties.get('implementation')).toEqual({
            path: ['implementation', 'type'],
            multiply: 1,
        });
        expect(object_type.export_properties.get('budget')).toEqual({
            path: ['limits', 'bytes'],
            multiply: 1048576,
        });
        expect(object_type.export_properties.get('ignored')).toEqual({
            path: null,
            multiply: 1,
        });
    });

    it('rejects malformed nested export mappings', () => {
        expect(() => register(make_schema({ export: { path: '   ' } }))).toThrow(
            'Object type "test" export.path must be a non-empty path.',
        );
        expect(() =>
            register(make_schema({ export: { path: ['search_orchestrator', ''] } })),
        ).toThrow('Object type "test" export.path must contain non-empty path segments.');
        expect(() => register(make_schema({ export: { properties: { value: '' } } }))).toThrow(
            'Object type "test" export.properties.value must be a non-empty path.',
        );
        expect(() =>
            register(
                make_schema({
                    export: { properties: { value: { path: 'value', multiply: Number.NaN } } },
                }),
            ),
        ).toThrow('Object type "test" export.properties.value.multiply must be a number.');
    });

    it('rejects a non-boolean export omit flag', () => {
        expect(() =>
            register(make_schema({ export: { omit: 'yes' as unknown as boolean } })),
        ).toThrow('Object type "test" export.omit must be a boolean.');
    });

    it('rejects export properties that are not a mapping', () => {
        expect(() =>
            register(
                make_schema({
                    export: { properties: [] as unknown as Record<string, never> },
                }),
            ),
        ).toThrow('Object type "test" export.properties must be a mapping.');
    });

    it('rejects export property targets that are neither paths nor mappings', () => {
        expect(() =>
            register(
                make_schema({
                    export: {
                        properties: { value: 42 as unknown as string },
                    },
                }),
            ),
        ).toThrow('Object type "test" export.properties.value must be a path, null, or a mapping.');
    });

    it('keeps a null export path for mappings that only omit', () => {
        const object_type = create_object_type(
            make_schema({ export: { properties: { debug: { path: null } } } }),
        );

        expect(object_type.export_properties.get('debug')).toEqual({ path: null, multiply: 1 });
    });
});

describe('slot shorthand and required placeholders', () => {
    it('accepts a numeric slot shorthand', () => {
        const object_type = create_object_type(
            make_schema({
                inputs: 2 as unknown as ObjectTypeSchema['inputs'],
                outputs: 0 as unknown as ObjectTypeSchema['outputs'],
            }),
        );

        expect(object_type.min_inputs).toBe(0);
        expect(object_type.max_inputs).toBe(2);
        expect(object_type.max_outputs).toBe(0);
        expect(object_type.role).toBe('sink');
    });

    it('creates false placeholders for required booleans', () => {
        const object_type = create_object_type(
            make_schema({ required: [{ name: 'enabled', type: 'boolean' }] }),
        );

        expect(object_type.create_default_properties()).toEqual({ enabled: false });
    });
});

describe('parse_pipeline_schema', () => {
    it('wraps YAML syntax errors with the document label', () => {
        expect(() => parse_pipeline_schema('objects: [', 'broken.yaml')).toThrow(
            'Could not parse pipeline schema broken.yaml',
        );
    });

    it('requires an objects array', () => {
        expect(() => parse_pipeline_schema('name: Empty', 'empty.yaml')).toThrow(
            'Pipeline schema empty.yaml must define an "objects" array.',
        );
    });

    it('parses a valid document', () => {
        const schema = parse_pipeline_schema(
            'version: 2\nname: Demo\nobjects:\n    - type: a\n      name: A\n',
        );

        expect(schema.version).toBe(2);
        expect(schema.name).toBe('Demo');
        expect(schema.objects).toHaveLength(1);
    });
});

describe('ObjectTypeRegistry', () => {
    const alpha = make_schema({ type: 'alpha', name: 'Alpha', description: 'Alpha object.' });
    const zeta = make_schema({ type: 'zeta', name: 'Zeta', description: 'Zeta object.' });
    const source = make_schema({
        type: 'inlet',
        name: 'Inlet',
        description: 'An inlet.',
        inputs: { max: 0 },
        outputs: { max: 1 },
    });
    const sink = make_schema({
        type: 'outlet',
        name: 'Outlet',
        description: 'An outlet.',
        inputs: { max: 1 },
        outputs: { max: 0 },
    });

    function make_registry(): ObjectTypeRegistry {
        return new ObjectTypeRegistry(
            {
                name: 'Test schema',
                version: 7,
                objects: [zeta, alpha, source, sink],
            },
            [],
        );
    }

    it('exposes the schema name and version', () => {
        const registry = make_registry();

        expect(registry.schema_name).toBe('Test schema');
        expect(registry.schema_version).toBe(7);
    });

    it('registers every schema object', () => {
        const registry = make_registry();

        expect(
            registry
                .all()
                .map((object_type) => object_type.id)
                .sort(),
        ).toEqual(['alpha', 'inlet', 'outlet', 'zeta']);
    });

    it('rejects duplicate type ids', () => {
        expect(() => new ObjectTypeRegistry({ objects: [alpha, alpha] }, [])).toThrow(
            'Duplicate object type "alpha".',
        );
    });

    it('returns and requires types by id', () => {
        const registry = make_registry();

        expect(registry.get('alpha')?.name).toBe('Alpha');
        expect(registry.get('missing')).toBeUndefined();
        expect(registry.require('zeta').name).toBe('Zeta');
        expect(() => registry.require('missing')).toThrow('Unknown object type "missing".');
    });

    it('groups palette types by derived role and sorts by name', () => {
        const registry = make_registry();
        const groups = registry.role_groups();

        expect(groups.map((group) => group.label)).toEqual(['Sources', 'Transforms', 'Sinks']);
        expect(groups[0].types.map((object_type) => object_type.id)).toEqual(['inlet']);
        expect(groups[1].types.map((object_type) => object_type.id)).toEqual(['alpha', 'zeta']);
        expect(groups[2].types.map((object_type) => object_type.id)).toEqual(['outlet']);
    });

    it('omits role groups that would be empty', () => {
        const registry = new ObjectTypeRegistry({ objects: [alpha] }, []);

        expect(registry.role_groups().map((group) => group.role)).toEqual(['transform']);
    });

    it('keeps built-ins out of the palette but available to the graph', () => {
        const registry = new ObjectTypeRegistry({ objects: [alpha] }, [
            make_schema({
                type: 'builtin.test',
                name: 'Builtin',
                description: 'A built-in endpoint.',
                builtin: true,
                inputs: { max: 0 },
                outputs: { max: 1 },
            }),
        ]);

        expect(registry.all()).toHaveLength(2);
        expect(registry.palette_types().map((object_type) => object_type.id)).toEqual(['alpha']);
        expect(registry.require('builtin.test').is_builtin).toBe(true);
    });
});

describe('default pipeline schema', () => {
    it('loads the checked-in schema document', () => {
        expect(pipeline_schema.name).toBe('Default pipeline schema');
        expect(pipeline_schema.version).toBe(1);
        expect(pipeline_schema.objects).toHaveLength(15);
    });

    it('declares unique, complete object types', () => {
        const types = pipeline_schema.objects ?? [];
        const ids = new Set(types.map((object_type) => object_type.type));

        expect(ids.size).toBe(types.length);

        for (const object_type of types) {
            expect(object_type.description.trim().length).toBeGreaterThan(0);
            expect(object_type.inputs).toBeDefined();
            expect(object_type.outputs).toBeDefined();
        }
    });

    it('loads the same document through the loader', () => {
        const loaded = load_pipeline_schema();

        expect(loaded.objects).toHaveLength(15);
        expect(loaded.objects?.map((object_type) => object_type.type)).toEqual(
            pipeline_schema.objects?.map((object_type) => object_type.type),
        );
    });

    it('builds a registry with built-in endpoints', () => {
        expect(object_type_registry.all()).toHaveLength(17);
        expect(object_type_registry.palette_types()).toHaveLength(15);
        expect(object_type_registry.require(BUILTIN_SOURCE_ID).role).toBe('source');
        expect(object_type_registry.require(BUILTIN_SOURCE_ID).is_builtin).toBe(true);
        expect(object_type_registry.require(BUILTIN_SINK_ID).role).toBe('sink');
        expect(object_type_registry.require(BUILTIN_SINK_ID).is_builtin).toBe(true);
    });

    it('exposes the expected example objects', () => {
        const map = object_type_registry.require('map');
        const join = object_type_registry.require('join');
        const split = object_type_registry.require('split');
        const console_sink = object_type_registry.require('console-sink');

        expect(map.role).toBe('transform');
        expect(map.required_properties.map((property) => property.name)).toEqual(['expression']);
        expect(join.role).toBe('transform');
        expect(join.max_inputs).toBe(2);
        expect(split.max_outputs).toBe(2);
        expect(console_sink.role).toBe('sink');
        expect(console_sink.required_properties.map((property) => property.name)).toEqual([
            'prefix',
        ]);
    });
});
