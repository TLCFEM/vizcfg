import { describe, expect, it } from 'vitest';
import { PipelineNode } from '../../src/domain/node';
import { make_node, make_type } from '../support/factories';

const type_with_fields = make_type({
    type: 'configured',
    name: 'Configured',
    description: 'An object with fields.',
    required: [
        { name: 'expression', type: 'text' },
        { name: 'count', type: 'number' },
    ],
    optional: [
        { name: 'meta', type: 'json' },
        { name: 'note', type: 'string' },
    ],
});

const builtin_type = make_type({
    type: 'builtin.test',
    name: 'Endpoint',
    description: 'A built-in endpoint.',
    builtin: true,
    inputs: { min: 0, max: 0 },
    outputs: { min: 0, max: 1 },
});

describe('PipelineNode state', () => {
    it('exposes its type capabilities', () => {
        const node = make_node('node', type_with_fields);

        expect(node.is_builtin).toBe(false);
        expect(node.accepts_input).toBe(true);
        expect(node.accepts_output).toBe(true);
    });

    it('flags built-in nodes', () => {
        const node = make_node('node', builtin_type);

        expect(node.is_builtin).toBe(true);
        expect(node.accepts_input).toBe(false);
        expect(node.accepts_output).toBe(true);
    });

    it('validates its own property values', () => {
        const node = make_node('node', type_with_fields, { x: 0, y: 0 }, {});

        expect(node.issues.map((issue) => issue.key)).toEqual(['expression', 'count']);
    });

    it('combines property and slot issues', () => {
        const required_slots = make_type({
            inputs: { min: 1, max: 1 },
            outputs: { min: 1, max: 1 },
            required: [{ name: 'expression', type: 'text' }],
        });
        const node = make_node('node', required_slots, { x: 0, y: 0 }, {});
        const issues = node.issues_for_links(0, 0);

        expect(issues.map((issue) => issue.key)).toEqual(['expression', 'inputs', 'outputs']);
    });

    it('omits slot issues when the counts are within range', () => {
        const node = make_node(
            'node',
            type_with_fields,
            { x: 0, y: 0 },
            { expression: 'item.id', count: 2 },
        );

        expect(node.issues_for_links(1, 1)).toEqual([]);
    });

    it('lists every configured field with its value', () => {
        const node = make_node(
            'node',
            type_with_fields,
            { x: 0, y: 0 },
            { expression: 'item.id', count: 7 },
        );

        expect(node.parameters).toEqual([
            { key: 'expression', label: 'expression', value: 'item.id' },
            { key: 'count', label: 'count', value: '7' },
        ]);
    });

    it('keeps required fields visible when they are empty', () => {
        const node = make_node('node', type_with_fields);

        expect(node.parameters.map((parameter) => `${parameter.key}:${parameter.value}`)).toEqual([
            'expression:—',
            'count:—',
        ]);
    });

    it('stringifies values that JSON cannot represent', () => {
        const circular: Record<string, unknown> = {};
        circular.self = circular;
        const optional_type = make_type({
            required: [],
            optional: [{ name: 'extra', type: 'json' }],
        });
        const node = make_node('node', optional_type, { x: 0, y: 0 }, { extra: circular });

        expect(node.parameters).toEqual([
            { key: 'extra', label: 'extra', value: '[object Object]' },
        ]);
    });

    it('omits optional fields that have no configured value', () => {
        const optional_type = make_type({
            required: [],
            optional: [
                { name: 'path', type: 'string' },
                { name: 'depth', type: 'number' },
                { name: 'extra', type: 'string' },
            ],
        });
        const node = make_node('node', optional_type, { x: 0, y: 0 }, { path: '/tmp' });

        expect(node.parameters).toEqual([{ key: 'path', label: 'path', value: '/tmp' }]);
    });
});

describe('PipelineNode updates', () => {
    const start = new PipelineNode(
        'node',
        type_with_fields,
        'Start',
        { x: 10, y: 20 },
        { expression: 'item.id', count: 1 },
    );

    it('moves without mutating the original', () => {
        const moved = start.with_position({ x: 100, y: 200 });

        expect(moved).not.toBe(start);
        expect(moved.position).toEqual({ x: 100, y: 200 });
        expect(start.position).toEqual({ x: 10, y: 20 });
        expect(moved.properties).toBe(start.properties);
    });

    it('renames without mutating the original', () => {
        const renamed = start.with_label('Renamed');

        expect(renamed.label).toBe('Renamed');
        expect(start.label).toBe('Start');
        expect(renamed.position).toBe(start.position);
    });

    it('updates and coerces declared properties', () => {
        const updated = start.with_property('count', '42');

        expect(updated.properties.count).toBe(42);
        expect(start.properties.count).toBe(1);
        expect(updated.properties.expression).toBe('item.id');
    });

    it('stores undeclared properties without coercion', () => {
        const updated = start.with_property('custom', '42');

        expect(updated.properties.custom).toBe('42');
    });
});

describe('PipelineNode serialization', () => {
    it('exports declared fields in declaration order', () => {
        const node = make_node(
            'node',
            type_with_fields,
            { x: 0, y: 0 },
            { note: 'hello', meta: '{"ok":true}', count: 3, expression: 'item.id' },
        );
        const properties = node.serialized_properties();

        expect(Object.keys(properties)).toEqual(['expression', 'count', 'meta', 'note']);
        expect(properties).toEqual({
            expression: 'item.id',
            count: 3,
            meta: { ok: true },
            note: 'hello',
        });
    });

    it('drops undeclared and undefined fields', () => {
        const node = make_node(
            'node',
            type_with_fields,
            { x: 0, y: 0 },
            { expression: 'item.id', count: undefined, extra: 'nope' },
        );

        expect(node.serialized_properties()).toEqual({ expression: 'item.id' });
    });

    it('keeps malformed JSON as text', () => {
        const node = make_node(
            'node',
            type_with_fields,
            { x: 0, y: 0 },
            { expression: 'item.id', count: 1, meta: '{oops' },
        );

        expect(node.serialized_properties().meta).toBe('{oops');
    });

    it('serializes the node shape', () => {
        const node = make_node(
            'node',
            type_with_fields,
            { x: 0, y: 0 },
            { expression: 'item.id', count: 1, note: 'hello' },
        );

        expect(node.to_serialized()).toEqual({
            id: 'node',
            type: 'configured',
            label: 'node',
            properties: {
                expression: 'item.id',
                count: 1,
                note: 'hello',
            },
        });
    });
});
