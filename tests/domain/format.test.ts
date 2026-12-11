import { describe, expect, it } from 'vitest';
import { pluralize } from '../../src/domain/format';

describe('pluralize', () => {
    it('uses the singular form for one item', () => {
        expect(pluralize(1, 'object')).toBe('1 object');
    });

    it('uses the plural form for zero and many items', () => {
        expect(pluralize(0, 'object')).toBe('0 objects');
        expect(pluralize(3, 'object')).toBe('3 objects');
    });

    it('accepts an irregular plural', () => {
        expect(pluralize(2, 'entry', 'entries')).toBe('2 entries');
    });
});
