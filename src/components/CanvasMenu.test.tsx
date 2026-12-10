import { afterEach, describe, expect, it } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import CanvasMenu from './CanvasMenu';
import { THEME_STORAGE_KEY, create_canvas_settings } from '../domain/settings';
import { create_schema_controller } from '../domain/schema';
import { create_pipeline_controller } from '../domain/pipeline';

const disposers: Array<() => void> = [];

function mount() {
    const schema = create_schema_controller();
    const controller = create_pipeline_controller(schema.registry);
    const settings = create_canvas_settings();
    const container = document.createElement('div');
    document.body.append(container);
    disposers.push(
        render(
            () => <CanvasMenu settings={settings} schema={schema} controller={controller} />,
            container,
        ),
    );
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
    it('shows the active schema and the workspace actions', () => {
        const { container } = mount();

        expect(container.textContent).toContain('Default pipeline schema');
        expect(container.textContent).toContain('15 objects');
        expect(button_with_text(container, '⚙ Settings')).toBeDefined();
        expect(button_with_text(container, 'Export YAML')).toBeDefined();
        expect(button_with_text(container, 'Tidy up')).toBeDefined();
        expect(button_with_text(container, 'Reset')).toBeDefined();
    });

    it('collapses and expands the action list', () => {
        const { container } = mount();
        const toggle = container.querySelector<HTMLButtonElement>('.panel-fold')!;

        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(container.querySelector('.canvas-menu__actions')).not.toBeNull();

        toggle.click();
        flush();

        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(container.querySelector('.canvas-menu__actions')).toBeNull();

        toggle.click();
        flush();

        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(container.querySelector('.canvas-menu__actions')).not.toBeNull();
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
