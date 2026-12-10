import { afterEach, describe, expect, it } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import CanvasMenu from './CanvasMenu';
import { THEME_STORAGE_KEY } from '../domain/settings';
import { create_schema_controller } from '../domain/schema';
import { create_pipeline_controller } from '../domain/pipeline';
import { require_button } from '../test/dom';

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
        expect(require_button(container, 'Export YAML')).toBeDefined();
        expect(require_button(container, 'Tidy up')).toBeDefined();
        expect(require_button(container, 'Reset')).toBeDefined();

        expect(container.textContent).toContain('Object schema');
        expect(container.textContent).toContain('Default pipeline schema');
        expect(container.textContent).toContain('15 objects');
        expect(container.textContent).toContain('Load schema');
        expect(container.textContent).toContain('PAL example');
        expect(container.textContent).toContain('Custom file');
        expect(require_button(container, 'Restore default')).toBeDefined();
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

        require_button(container, 'Reset').click();
        flush();

        expect(controller.nodes()).toHaveLength(0);
    });
});
