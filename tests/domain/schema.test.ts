import { describe, expect, it } from 'vitest';
import { flush } from 'solid-js';
import { create_schema_controller } from '../../src/domain/schema';

const custom_schema = `
version: 3
name: Uploaded schema
objects:
    - type: alpha
      name: Alpha
      description: First uploaded object.
      icon: A
      color: '#123456'
      inputs:
          min: 0
          max: 0
      outputs:
          min: 0
          max: 1
      required:
          - name: label
            type: string
            default: ready
`;

describe('schema controller', () => {
    it('starts with the checked-in default schema', () => {
        const schema = create_schema_controller();

        expect(schema.info()).toMatchObject({
            name: 'Default pipeline schema',
            version: 1,
            object_count: 15,
            source: 'Default schema',
        });
        expect(schema.registry().get('map')?.name).toBe('Map Fields');
        expect(schema.error()).toBeNull();
    });

    it('loads a valid YAML document and exposes its objects', () => {
        const schema = create_schema_controller();
        const result = schema.load_text(custom_schema, 'custom.yaml');

        expect(result.ok).toBe(true);
        expect(result.message).toContain('custom.yaml');
        expect(result.registry?.get('alpha')?.color).toBe('#123456');

        flush();

        expect(schema.info()).toMatchObject({
            name: 'Uploaded schema',
            version: 3,
            object_count: 1,
            source: 'custom.yaml',
        });
        expect(schema.registry().get('alpha')?.name).toBe('Alpha');
        expect(schema.registry().get('map')).toBeUndefined();
        expect(schema.error()).toBeNull();
        expect(schema.status()).toContain('Loaded 1 object');
    });

    it('accepts JSON schemas through the same parser', () => {
        const schema = create_schema_controller();
        const result = schema.load_text(
            JSON.stringify({
                name: 'JSON schema',
                objects: [
                    {
                        type: 'json-source',
                        name: 'JSON Source',
                        description: 'A source from JSON.',
                        inputs: { min: 0, max: 0 },
                        outputs: { min: 0, max: 1 },
                    },
                ],
            }),
            'custom.json',
        );

        expect(result.ok).toBe(true);
        flush();
        expect(schema.registry().get('json-source')?.role).toBe('source');
    });

    it('keeps the previous library when a document is malformed', () => {
        const schema = create_schema_controller();
        const before = schema.registry();
        const result = schema.load_text('version: 1\nobjects: nope\n', 'broken.yaml');

        expect(result.ok).toBe(false);
        expect(result.registry).toBeUndefined();
        expect(result.message).toContain('objects');

        flush();

        expect(schema.registry()).toBe(before);
        expect(schema.error()).toContain('objects');
        expect(schema.status()).toBeNull();
    });

    it('rejects a document whose object definitions are invalid', () => {
        const schema = create_schema_controller();
        const result = schema.load_text(
            `
objects:
    - type: broken
      name: Broken
      description: ''
      inputs:
          min: 0
          max: 0
      outputs:
          min: 0
          max: 1
`,
            'broken.yaml',
        );

        expect(result.ok).toBe(false);
        expect(result.message).toContain('must declare a description');
    });

    it('rejects a schema without any non-built-in objects', () => {
        const schema = create_schema_controller();
        const result = schema.load_text('name: Empty\nobjects: []\n', 'empty.yaml');

        expect(result.ok).toBe(false);
        expect(result.message).toContain('does not declare any objects');
    });

    it('clears status and error messages', () => {
        const schema = create_schema_controller();

        schema.load_text('objects: nope\n', 'broken.yaml');
        flush();
        expect(schema.error()).not.toBeNull();

        schema.clear_status();
        flush();
        expect(schema.error()).toBeNull();
        expect(schema.status()).toBeNull();

        schema.load_text(custom_schema, 'custom.yaml');
        flush();
        expect(schema.status()).not.toBeNull();

        schema.clear_status();
        flush();
        expect(schema.status()).toBeNull();
    });

    it('loads the bundled PAL schema and restores the default', () => {
        const schema = create_schema_controller();
        const pal = schema.load_pal_example();

        expect(pal.ok).toBe(true);
        flush();

        expect(schema.info().name).toBe('PAL search schema');
        expect(schema.info().object_count).toBeGreaterThan(20);
        expect(schema.registry().get('input_stream')?.role).toBe('source');
        expect(schema.registry().get('search_orchestrator')?.max_outputs).toBe(3);
        expect(schema.registry().get('dm_trial_aggregator')?.role).toBe('sink');
        expect(schema.registry().get('ffa_dm_distiller')?.name).toBe('FFA DM Distiller');

        const restored = schema.load_default();
        expect(restored.ok).toBe(true);
        flush();

        expect(schema.info().name).toBe('Default pipeline schema');
        expect(schema.registry().get('map')?.name).toBe('Map Fields');
        expect(schema.registry().get('input_stream')).toBeUndefined();
    });

    it('loads the bundled metaschema that describes schema constructs', () => {
        const schema = create_schema_controller();
        const result = schema.load_metaschema_example();

        expect(result.ok).toBe(true);
        flush();

        expect(schema.info()).toMatchObject({
            name: 'Schema metaschema',
            version: 1,
            object_count: 6,
            source: 'Metaschema schema',
        });

        const registry = schema.registry();
        expect(registry.require('schema_document').role).toBe('source');
        expect(registry.require('object_type').role).toBe('transform');
        expect(registry.require('slot_range').role).toBe('sink');
        expect(registry.require('property_definition').role).toBe('sink');
        expect(registry.require('connection_rule').role).toBe('sink');
        expect(registry.require('export_mapping').role).toBe('sink');

        expect(registry.require('object_type').accepts_precondition('schema_document')).toBe(true);
        expect(registry.require('object_type').accepts_postcondition('property_definition')).toBe(
            true,
        );
        expect(registry.require('property_definition').property('type')?.options).toEqual([
            'string',
            'text',
            'number',
            'boolean',
            'select',
            'json',
            'password',
        ]);
        expect(registry.require('connection_rule').property('entries')?.type).toBe('json');
        expect(registry.require('export_mapping').property('properties')?.type).toBe('json');

        for (const type of registry.palette_types()) {
            expect(type.description.length).toBeGreaterThan(0);
            expect(type.max_inputs + type.max_outputs).toBeGreaterThan(0);
            expect(type.properties.length).toBeGreaterThan(0);
        }
    });

    it('returns every PAL object with a complete declaration', () => {
        const schema = create_schema_controller();
        schema.load_pal_example();
        flush();

        const types = schema.registry().palette_types();

        expect(types.length).toBe(schema.info().object_count);
        expect(new Set(types.map((type) => type.id)).size).toBe(types.length);
        expect(new Set(types.map((type) => type.role))).toEqual(
            new Set(['source', 'transform', 'sink']),
        );

        for (const type of types) {
            expect(type.name.length).toBeGreaterThan(0);
            expect(type.description.length).toBeGreaterThan(0);
            expect(type.max_inputs + type.max_outputs).toBeGreaterThan(0);
            expect(type.properties.length).toBeGreaterThan(0);
            expect(type.precondition.length).toBeGreaterThan(0);
            expect(type.postcondition.length).toBeGreaterThan(0);
        }
    });

    it('loads the PAL data-flow conditions', () => {
        const schema = create_schema_controller();
        schema.load_pal_example();
        flush();

        const fft = schema.registry().require('fft');
        const dedispersion = schema.registry().require('dedispersion');
        const spectrum_former = schema.registry().require('spectrum_former');

        expect(fft.accepts_precondition('dedispersion')).toBe(true);
        expect(fft.accepts_precondition('input_stream')).toBe(false);
        expect(fft.accepts_precondition('fft')).toBe(false);
        expect(fft.accepts_postcondition('deredden')).toBe(true);
        expect(fft.accepts_postcondition('ffa')).toBe(false);

        expect(dedispersion.accepts_precondition('input_stream')).toBe(true);
        expect(dedispersion.accepts_postcondition('dm_trial_aggregator')).toBe(true);
        expect(dedispersion.accepts_postcondition('file_writer')).toBe(false);

        expect(spectrum_former.accepts_precondition('fourier_resampler')).toBe(true);
        expect(spectrum_former.accepts_postcondition('harmonic_sum')).toBe(true);
        expect(spectrum_former.accepts_postcondition('candidate_sink')).toBe(false);
    });
});
