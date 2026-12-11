import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import CanvasMenu from '../../src/components/CanvasMenu';
import { THEME_STORAGE_KEY } from '../../src/domain/settings';
import { create_schema_controller } from '../../src/domain/schema';
import { create_pipeline_controller } from '../../src/domain/pipeline';
import { require_button } from '../support/dom';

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
        expect(require_button(container, 'Export config')).toBeDefined();
        expect(require_button(container, 'Import config')).toBeDefined();
        expect(require_button(container, 'Tidy up')).toBeDefined();
        expect(require_button(container, 'Reset')).toBeDefined();

        expect(container.textContent).toContain('Object schema');
        expect(container.textContent).toContain('Default pipeline schema');
        expect(container.textContent).toContain('15 objects');
        expect(container.textContent).toContain('Load schema');
        expect(container.textContent).toContain('Metaschema');
        expect(container.textContent).toContain('PAL schema');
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

    it('reflows the canvas from the panel', () => {
        const { container, controller } = mount();
        const first = controller.add_node('map', { x: 600, y: 300 })!;
        flush();
        const second = controller.add_node('map', { x: 0, y: 0 })!;
        flush();
        controller.add_link(first.id, second.id);
        flush();

        require_button(container, 'Tidy up').click();
        flush();

        const positions = new Map(
            controller.nodes().map((node) => [node.id, node.position] as const),
        );
        expect(positions.get(first.id)!.x).toBeLessThan(positions.get(second.id)!.x);
        expect(controller.edges()).toHaveLength(1);
    });

    it('opens the device file picker for a configuration upload', () => {
        const { container } = mount();
        const file_input = container.querySelector<HTMLInputElement>(
            '.canvas-menu__actions input[type="file"]',
        )!;
        const open_picker = vi.spyOn(file_input, 'click').mockImplementation(() => {});

        require_button(container, 'Import config').click();
        flush();

        expect(open_picker).toHaveBeenCalledTimes(1);
    });

    it('uploads a configuration file and renders the graph', async () => {
        const { container, controller } = mount();
        const file = new File(
            [
                `
name: Uploaded pipeline
version: 1
entry: builtin.source
exit: builtin.sink
nodes:
    - id: source-1
      type: http-source
      label: Source
      properties:
          url: https://api.example.com/items
    - id: map-1
      type: map
      label: Map
      properties:
          expression: item.id
edges:
    - from: source-1
      to: map-1
`,
            ],
            'pipeline.yaml',
            { type: 'text/yaml' },
        );
        const input = container.querySelector<HTMLInputElement>(
            '.canvas-menu__actions input[type="file"]',
        )!;
        Object.defineProperty(input, 'files', { value: [file] });
        input.dispatchEvent(new Event('change', { bubbles: true }));

        await new Promise((resolve) => setTimeout(resolve, 20));
        flush();

        expect(controller.pipeline_name()).toBe('Uploaded pipeline');
        expect(controller.nodes().map((node) => node.id)).toEqual(['source-1', 'map-1']);
        expect(controller.edges().map((edge) => edge.id)).toEqual(['source-1->map-1']);
        expect(container.textContent).toContain('Loaded 2 objects and 1 link');
    });

    it('shows a configuration parse error without clearing the canvas', async () => {
        const { container, controller } = mount();
        controller.add_node('map', { x: 10, y: 10 });
        flush();

        const file = new File(['nodes: not-an-array'], 'broken.yaml', {
            type: 'text/yaml',
        });
        const input = container.querySelector<HTMLInputElement>(
            '.canvas-menu__actions input[type="file"]',
        )!;
        Object.defineProperty(input, 'files', { value: [file] });
        input.dispatchEvent(new Event('change', { bubbles: true }));

        await new Promise((resolve) => setTimeout(resolve, 20));
        flush();

        expect(controller.nodes()).toHaveLength(1);
        expect(container.textContent).toContain('must define a "nodes" array');
    });
});
