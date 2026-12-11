import { describe, expect, it } from 'vitest';
import { mergeProps, splitProps } from '../../src/compat/solid';

describe('mergeProps', () => {
    it('lets later sources override earlier ones', () => {
        const merged = mergeProps({ label: 'default', count: 1 }, { label: 'custom' });

        expect(merged.label).toBe('custom');
        expect(merged.count).toBe(1);
    });

    it('falls back to an earlier source when a later value is undefined', () => {
        const merged = mergeProps({ label: 'default' }, { label: undefined });

        expect(merged.label).toBe('default');
    });

    it('resolves accessor sources and keeps getters live', () => {
        let label = 'first';
        const merged = mergeProps(() => ({ label, derived: `${label}!` }), {
            get count() {
                return label.length;
            },
        });

        expect(merged.label).toBe('first');
        expect(merged.count).toBe(5);

        label = 'second';

        expect(merged.label).toBe('second');
        expect(merged.derived).toBe('second!');
        expect(merged.count).toBe(6);
    });

    it('enumerates the union of source keys', () => {
        const merged = mergeProps({ first: 1 }, { second: 2, first: 3 });

        expect(Object.keys(merged).sort()).toEqual(['first', 'second']);
        expect({ ...merged }).toEqual({ first: 3, second: 2 });
    });
});

describe('splitProps', () => {
    it('returns one object per key group plus the remaining props', () => {
        const [first, second, rest] = splitProps({ a: 1, b: 2, c: 3 }, ['a'], ['b']);

        expect(first).toEqual({ a: 1 });
        expect(second).toEqual({ b: 2 });
        expect(rest).toEqual({ c: 3 });
    });

    it('preserves source getters so reactive props stay live', () => {
        let reads = 0;
        const props = {
            get counted() {
                reads += 1;
                return reads;
            },
            plain: 'value',
        };
        const [picked, rest] = splitProps(props, ['counted']);

        expect(picked.counted).toBe(1);
        expect(picked.counted).toBe(2);
        expect(rest.plain).toBe('value');
        expect('counted' in rest).toBe(false);
    });

    it('accepts a single string key as shorthand for a group', () => {
        const [picked, rest] = splitProps({ children: 'child', label: 'Label' }, 'children');

        expect(picked).toEqual({ children: 'child' });
        expect(rest).toEqual({ label: 'Label' });
    });
});
