import { afterEach, describe, expect, it } from 'vitest';
import {
    NODE_TYPE_MIME,
    PALETTE_DRAG_END,
    PALETTE_DRAG_MOVE,
    PALETTE_DRAG_START,
    create_palette_drag,
    read_node_drag_data,
    write_node_drag_data,
    type PaletteDragDetail,
    type PaletteDragPayload,
} from '../../src/components/drag-drop';

const payload: PaletteDragPayload = {
    type_id: 'map',
    label: 'Map Fields',
    icon: '⇄',
    color: '#f97316',
    slots: '1→1',
    multi: false,
};

const cleanups: Array<() => void> = [];

function listen(): PaletteDragDetail[] {
    const events: PaletteDragDetail[] = [];
    const listener = (event: Event) => {
        events.push((event as CustomEvent<PaletteDragDetail>).detail);
    };
    window.addEventListener(PALETTE_DRAG_END, listener);
    cleanups.push(() => window.removeEventListener(PALETTE_DRAG_END, listener));

    return events;
}

function pointer(type: string, init: PointerEventInit): PointerEvent {
    return new PointerEvent(type, init);
}

afterEach(() => {
    for (const cleanup of cleanups.splice(0)) {
        cleanup();
    }
    document.body.classList.remove('is-palette-dragging');
    document.querySelectorAll('.palette-drag-ghost').forEach((ghost) => ghost.remove());
});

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

describe('palette drag controller', () => {
    it('ignores secondary buttons', () => {
        const drag = create_palette_drag();
        const events = listen();

        drag.start(payload, pointer('pointerdown', { button: 2, clientX: 0, clientY: 0 }));

        window.dispatchEvent(pointer('pointermove', { clientX: 50, clientY: 50 }));
        window.dispatchEvent(pointer('pointerup', { clientX: 50, clientY: 50 }));

        expect(events).toHaveLength(0);
        expect(document.querySelector('.palette-drag-ghost')).toBeNull();
    });

    it('ignores movement below the drag threshold', () => {
        const drag = create_palette_drag();
        const events = listen();

        drag.start(payload, pointer('pointerdown', { button: 0, clientX: 10, clientY: 10 }));
        window.dispatchEvent(pointer('pointermove', { clientX: 13, clientY: 13 }));

        expect(document.querySelector('.palette-drag-ghost')).toBeNull();
        expect(events).toHaveLength(0);

        drag.cancel();
    });

    it('ignores duplicate coordinates from the compatibility mouse event', () => {
        const drag = create_palette_drag();
        const moves: PaletteDragDetail[] = [];
        const listener = (event: Event) =>
            moves.push((event as CustomEvent<PaletteDragDetail>).detail);
        window.addEventListener(PALETTE_DRAG_MOVE, listener);
        cleanups.push(() => window.removeEventListener(PALETTE_DRAG_MOVE, listener));

        drag.start(payload, pointer('pointerdown', { button: 0, clientX: 10, clientY: 10 }));
        window.dispatchEvent(pointer('pointermove', { clientX: 50, clientY: 50 }));
        window.dispatchEvent(new MouseEvent('mousemove', { clientX: 50, clientY: 50 }));

        expect(moves).toHaveLength(1);

        drag.cancel();
    });

    it('ignores events from a different pointer', () => {
        const drag = create_palette_drag();
        const events = listen();

        drag.start(
            payload,
            pointer('pointerdown', { button: 0, clientX: 10, clientY: 10, pointerId: 1 }),
        );
        window.dispatchEvent(pointer('pointermove', { clientX: 90, clientY: 90, pointerId: 2 }));
        window.dispatchEvent(pointer('pointerup', { clientX: 90, clientY: 90, pointerId: 2 }));

        expect(document.querySelector('.palette-drag-ghost')).toBeNull();
        expect(events).toHaveLength(0);

        drag.cancel();
    });

    it('marks the ghost when the payload supports multiple slots', () => {
        const drag = create_palette_drag();

        drag.start(
            { ...payload, multi: true },
            pointer('pointerdown', { button: 0, clientX: 10, clientY: 10 }),
        );
        window.dispatchEvent(pointer('pointermove', { clientX: 40, clientY: 40 }));

        expect(
            document
                .querySelector('.palette-drag-ghost')
                ?.classList.contains('palette-drag-ghost--multi'),
        ).toBe(true);

        drag.cancel();
    });

    it('cancels the drag when Escape is pressed', () => {
        const drag = create_palette_drag();
        const events = listen();

        drag.start(payload, pointer('pointerdown', { button: 0, clientX: 10, clientY: 10 }));
        window.dispatchEvent(pointer('pointermove', { clientX: 40, clientY: 40 }));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

        expect(events).toHaveLength(1);
        expect(events[0].cancelled).toBe(true);
        expect(document.querySelector('.palette-drag-ghost')).toBeNull();
        expect(document.body.classList.contains('is-palette-dragging')).toBe(false);
    });

    it('ignores other keys while dragging', () => {
        const drag = create_palette_drag();
        const events = listen();

        drag.start(payload, pointer('pointerdown', { button: 0, clientX: 10, clientY: 10 }));
        window.dispatchEvent(pointer('pointermove', { clientX: 40, clientY: 40 }));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

        expect(document.querySelector('.palette-drag-ghost')).not.toBeNull();

        drag.cancel();
        expect(events).toHaveLength(1);
    });

    it('cancels the drag when the window loses focus', () => {
        const drag = create_palette_drag();
        const events = listen();

        drag.start(payload, pointer('pointerdown', { button: 0, clientX: 10, clientY: 10 }));
        window.dispatchEvent(pointer('pointermove', { clientX: 40, clientY: 40 }));
        window.dispatchEvent(new Event('blur'));

        expect(events).toHaveLength(1);
        expect(events[0].cancelled).toBe(true);
    });

    it('ignores moves and releases when no drag is active', () => {
        const drag = create_palette_drag();
        const events = listen();

        expect(() => {
            window.dispatchEvent(pointer('pointermove', { clientX: 10, clientY: 10 }));
            window.dispatchEvent(pointer('pointerup', { clientX: 10, clientY: 10 }));
            window.dispatchEvent(new MouseEvent('mousemove', { clientX: 20, clientY: 20 }));
            window.dispatchEvent(new MouseEvent('mouseup', { clientX: 20, clientY: 20 }));
        }).not.toThrow();

        expect(events).toHaveLength(0);
        drag.cancel();
    });

    it('does not dispatch an end event for a press without movement', () => {
        const drag = create_palette_drag();
        const events = listen();

        drag.start(payload, pointer('pointerdown', { button: 0, clientX: 10, clientY: 10 }));
        window.dispatchEvent(pointer('pointerup', { clientX: 10, clientY: 10 }));

        expect(events).toHaveLength(0);
    });

    it('exposes cancel without an active drag safely', () => {
        const drag = create_palette_drag();
        const events = listen();

        expect(() => drag.cancel()).not.toThrow();
        expect(events).toHaveLength(0);
    });

    it('starts a new drag when the pointer is pressed elsewhere', () => {
        const drag = create_palette_drag();
        const events = listen();

        drag.start(payload, pointer('pointerdown', { button: 0, clientX: 10, clientY: 10 }));
        drag.start(
            { ...payload, type_id: 'join' },
            pointer('pointerdown', { button: 0, clientX: 200, clientY: 200 }),
        );
        window.dispatchEvent(pointer('pointermove', { clientX: 240, clientY: 240 }));
        window.dispatchEvent(pointer('pointerup', { clientX: 240, clientY: 240 }));

        expect(events).toHaveLength(1);
        expect(events[0].type_id).toBe('join');
        expect(events[0].client_x).toBe(240);
    });

    it('dispatches the start event once when the drag begins', () => {
        const drag = create_palette_drag();
        const starts: PaletteDragDetail[] = [];
        const listener = (event: Event) =>
            starts.push((event as CustomEvent<PaletteDragDetail>).detail);
        window.addEventListener(PALETTE_DRAG_START, listener);
        cleanups.push(() => window.removeEventListener(PALETTE_DRAG_START, listener));

        drag.start(payload, pointer('pointerdown', { button: 0, clientX: 10, clientY: 10 }));
        window.dispatchEvent(pointer('pointermove', { clientX: 50, clientY: 50 }));
        window.dispatchEvent(pointer('pointermove', { clientX: 60, clientY: 60 }));

        expect(starts).toHaveLength(1);

        drag.cancel();
    });
});
