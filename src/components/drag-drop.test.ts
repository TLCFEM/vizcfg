import { describe, expect, it } from 'vitest';
import { NODE_TYPE_MIME, read_node_drag_data, write_node_drag_data } from './drag-drop';

function fake_data_transfer() {
    const data = new Map<string, string>();

    return {
        effectAllowed: 'none',
        setData(type: string, value: string) {
            data.set(type, value);
        },
        getData(type: string) {
            return data.get(type) ?? '';
        },
    } as unknown as DataTransfer;
}

describe('drag data', () => {
    it('writes the object type to both the custom and plain MIME types', () => {
        const data_transfer = fake_data_transfer();

        write_node_drag_data(data_transfer, 'map');

        expect(data_transfer.getData(NODE_TYPE_MIME)).toBe('map');
        expect(data_transfer.getData('text/plain')).toBe('map');
        expect(data_transfer.effectAllowed).toBe('copy');
    });

    it('prefers the custom MIME type when reading', () => {
        const data_transfer = fake_data_transfer();
        data_transfer.setData(NODE_TYPE_MIME, 'join');
        data_transfer.setData('text/plain', 'fallback');

        expect(read_node_drag_data(data_transfer)).toBe('join');
    });

    it('falls back to plain text', () => {
        const data_transfer = fake_data_transfer();
        data_transfer.setData('text/plain', 'map');

        expect(read_node_drag_data(data_transfer)).toBe('map');
    });

    it('returns null when nothing usable is stored', () => {
        expect(read_node_drag_data(fake_data_transfer())).toBeNull();
    });
});
