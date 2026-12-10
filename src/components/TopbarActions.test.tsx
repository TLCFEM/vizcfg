import { afterEach, describe, expect, it } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import TopbarActions from './TopbarActions';
import { THEME_STORAGE_KEY, create_canvas_settings } from '../domain/settings';
import { create_schema_controller } from '../domain/schema';
import { create_pipeline_controller } from '../domain/pipeline';

const disposers: Array<() => void> = [];

function mount() {
    const settings = create_canvas_settings();
    const schema = create_schema_controller();
    const controller = create_pipeline_controller(schema.registry);
    const container = document.createElement('div');
    document.body.append(container);
    disposers.push(
        render(() => <TopbarActions settings={settings} controller={controller} />, container),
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

describe('TopbarActions', () => {
    it('shows the global workspace actions', () => {
        const { container } = mount();

        expect(button_with_text(container, '⚙ Settings')).toBeDefined();
        expect(button_with_text(container, 'Export YAML')).toBeDefined();
        expect(button_with_text(container, 'Tidy up')).toBeDefined();
        expect(button_with_text(container, 'Reset')).toBeDefined();
        expect(container.textContent).not.toContain('Object schema');
    });

    it('resets the canvas from the topbar', () => {
        const { container, controller } = mount();
        controller.add_node('map', { x: 10, y: 10 });
        flush();

        expect(controller.nodes()).toHaveLength(1);

        button_with_text(container, 'Reset').click();
        flush();

        expect(controller.nodes()).toHaveLength(0);
    });
});
