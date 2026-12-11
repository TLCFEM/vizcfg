import { afterEach, describe, expect, it } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import App from '../src/App';
import { THEME_STORAGE_KEY } from '../src/domain/settings';
import {
    PALETTE_DRAG_END,
    PALETTE_DRAG_MOVE,
    PALETTE_DRAG_START,
    type PaletteDragDetail,
} from '../src/components/drag-drop';
import { require_button } from './support/dom';

const disposers: Array<() => void> = [];

function rect(left: number, top: number, right: number, bottom: number): DOMRect {
    return {
        left,
        top,
        right,
        bottom,
        width: right - left,
        height: bottom - top,
        x: left,
        y: top,
        toJSON: () => ({}),
    } as DOMRect;
}

function mount() {
    const container = document.createElement('div');
    document.body.append(container);
    disposers.push(render(() => <App />, container));
    flush();

    const surface = container.querySelector<HTMLElement>('.canvas-surface');
    surface!.getBoundingClientRect = () => rect(0, 0, 900, 700);

    return { container, surface: surface! };
}

function drag(type: string, client_x: number, client_y: number): void {
    const detail: PaletteDragDetail = {
        type_id: 'map',
        label: 'Map Fields',
        icon: '⇄',
        color: '#f97316',
        slots: '1→1',
        multi: false,
        client_x,
        client_y,
        cancelled: false,
    };

    window.dispatchEvent(new CustomEvent(type, { detail }));
    flush();
}

function stat_texts(container: HTMLElement): string[] {
    return [...container.querySelectorAll('.stat')].map((stat) =>
        (stat.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );
}

afterEach(() => {
    for (const dispose of disposers.splice(0)) {
        dispose();
    }
    localStorage.removeItem(THEME_STORAGE_KEY);
    document.body.innerHTML = '';
});

describe('App shell', () => {
    it('renders the brand, pipeline name and empty statistics', () => {
        const { container } = mount();

        expect(container.querySelector('.brand h1')?.textContent).toBe('Pipeline Config Studio');
        expect(container.querySelector<HTMLInputElement>('.pipeline-name input')?.value).toBe(
            'Untitled pipeline',
        );
        expect(stat_texts(container)).toEqual(['0 objects', '0 links', '0 invalid']);
        expect(container.querySelector('.topbar__actions button')?.textContent).toContain(
            'Settings',
        );
    });

    it('renders the canvas, palette, workspace panel, toolbar and inspector slot', () => {
        const { container } = mount();

        expect(container.querySelector('.canvas-surface')).not.toBeNull();
        expect(container.querySelector('.palette')).not.toBeNull();
        expect(container.querySelector('.canvas-menu')).not.toBeNull();
        expect(container.querySelector('.connection-toolbar')).not.toBeNull();
        expect(container.querySelector('.inspector')).toBeNull();
        expect(container.querySelector('.canvas-hint')).not.toBeNull();
    });

    it('updates the pipeline name as it is typed', () => {
        const { container } = mount();
        const input = container.querySelector<HTMLInputElement>('.pipeline-name input')!;

        input.value = 'Nightly ingest';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        flush();

        expect(input.value).toBe('Nightly ingest');
    });

    it('adds a dragged object and updates the statistics', () => {
        const { container } = mount();

        drag(PALETTE_DRAG_START, 400, 300);
        drag(PALETTE_DRAG_MOVE, 420, 320);
        drag(PALETTE_DRAG_END, 420, 320);

        expect(container.querySelector('.canvas-hint')).toBeNull();
        expect(stat_texts(container)).toEqual(['1 object', '0 links', '1 invalid']);
        expect(container.querySelector('.inspector')).not.toBeNull();
    });

    it('returns to arrange mode when Escape is pressed', () => {
        const { container } = mount();

        require_button(container, '↗Link').click();
        flush();
        expect(require_button(container, '↗Link').getAttribute('aria-pressed')).toBe('true');

        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        flush();

        expect(require_button(container, '↕Arrange').getAttribute('aria-pressed')).toBe('true');
        expect(container.textContent).not.toContain('Done');
    });

    it('ignores other keys', () => {
        const { container } = mount();

        require_button(container, '⊘Unlink').click();
        flush();

        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        flush();

        expect(require_button(container, '⊘Unlink').getAttribute('aria-pressed')).toBe('true');
    });
});
