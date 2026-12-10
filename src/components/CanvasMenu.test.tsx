import { afterEach, describe, expect, it } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import CanvasMenu from './CanvasMenu';
import { THEME_STORAGE_KEY } from '../domain/settings';
import { create_schema_controller } from '../domain/schema';
import { create_pipeline_controller } from '../domain/pipeline';

const disposers: Array<() => void> = [];

function mount() {
    const schema = create_schema_controller();
    const controller = create_pipeline_controller(schema.registry);
    const container = document.createElement('div');
    document.body.append(container);
    disposers.push(render(() => <CanvasMenu schema={schema} controller={controller} />, container));
    flush();

    return { container, controller };
}

function button_with_text(container: HTMLElement, label: string): HTMLButtonElement {
    const button = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
        (candidate) => candidate.textContent?.trim() === label,
    );
    if (!button) {
        throw new Error(`No button labelled ${label}.`);
    }
    return button;
}

afterEach(() => {
    for (const dispose of disposers.splice(0)) {
        dispose();
    }
    localStorage.removeItem(THEME_STORAGE_KEY);
    document.body.innerHTML = '';
});

describe('CanvasMenu', () => {
    it('groups pipeline actions and schema controls', () => {
        const { container } = mount();

        expect(container.textContent).toContain('Pipeline');
        expect(button_with_text(container, 'Export YAML')).toBeDefined();
        expect(button_with_text(container, 'Tidy up')).toBeDefined();
        expect(button_with_text(container, 'Reset')).toBeDefined();

        expect(container.textContent).toContain('Object schema');
        expect(container.textContent).toContain('Default pipeline schema');
        expect(container.textContent).toContain('15 objects');
        expect(container.textContent).toContain('Load schema');
        expect(container.textContent).toContain('PAL example');
        expect(container.textContent).toContain('Custom file');
        expect(button_with_text(container, 'Restore default')).toBeDefined();
    });

    it('collapses and expands the panel body', () => {
        const { container } = mount();
        const toggle = container.querySelector<HTMLButtonElement>('.panel-fold')!;

        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(container.querySelector('.canvas-menu__body')).not.toBeNull();

        toggle.click();
        flush();

        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(container.querySelector('.canvas-menu__body')).toBeNull();
        expect(container.textContent).toContain('Default pipeline schema');

        toggle.click();
        flush();

        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(container.querySelector('.canvas-menu__body')).not.toBeNull();
    });

    it('resets the canvas from the panel', () => {
        const { container, controller } = mount();
        controller.add_node('map', { x: 10, y: 10 });
        flush();

        expect(controller.nodes()).toHaveLength(1);

        button_with_text(container, 'Reset').click();
        flush();

        expect(controller.nodes()).toHaveLength(0);
    });
});
