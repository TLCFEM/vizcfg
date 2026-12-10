import { afterEach, describe, expect, it } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import CanvasMenu from './CanvasMenu';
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

    return { container };
}

afterEach(() => {
    for (const dispose of disposers.splice(0)) {
        dispose();
    }
    document.body.innerHTML = '';
});

describe('CanvasMenu', () => {
    it('shows the active schema and its controls', () => {
        const { container } = mount();

        expect(container.textContent).toContain('Object schema');
        expect(container.textContent).toContain('Default pipeline schema');
        expect(container.textContent).toContain('15 objects');
        expect(container.textContent).toContain('Upload schema');
        expect(container.textContent).toContain('Load PAL example');
        expect(container.textContent).toContain('Restore default');
        expect(container.textContent).not.toContain('Export YAML');
        expect(container.textContent).not.toContain('Tidy up');
        expect(container.textContent).not.toContain('Reset');
    });

    it('collapses and expands the schema controls', () => {
        const { container } = mount();
        const toggle = container.querySelector<HTMLButtonElement>('.panel-fold')!;

        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(container.querySelector('.schema-settings')).not.toBeNull();

        toggle.click();
        flush();

        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(container.querySelector('.schema-settings')).toBeNull();
        expect(container.textContent).toContain('Default pipeline schema');

        toggle.click();
        flush();

        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(container.querySelector('.schema-settings')).not.toBeNull();
    });
});
