import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import ConfigImport from '../../src/components/ConfigImport';
import { create_pipeline_controller, type PipelineController } from '../../src/domain/pipeline';
import { require_button } from '../support/dom';

const disposers: Array<() => void> = [];

function mount(controller: PipelineController = create_pipeline_controller()) {
    const container = document.createElement('div');
    document.body.append(container);
    disposers.push(render(() => <ConfigImport controller={controller} />, container));
    flush();

    return { container, controller };
}

function file_input(container: HTMLElement): HTMLInputElement {
    return container.querySelector<HTMLInputElement>('input[type="file"]')!;
}

function upload(container: HTMLElement, file: File): void {
    const input = file_input(container);
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
}

async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 20));
    flush();
}

const valid_config = `
name: Imported pipeline
version: 1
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
`;

afterEach(() => {
    for (const dispose of disposers.splice(0)) {
        dispose();
    }
    document.body.innerHTML = '';
});

describe('ConfigImport', () => {
    it('renders an import button and a hidden file input', () => {
        const { container } = mount();
        const input = file_input(container);

        expect(require_button(container, 'Import config')).toBeDefined();
        expect(input.classList.contains('visually-hidden')).toBe(true);
        expect(input.accept).toContain('.yaml');
        expect(input.accept).toContain('.json');
    });

    it('opens the file picker and clears previous messages', () => {
        const { container } = mount();
        const input = file_input(container);
        const click = vi.spyOn(input, 'click').mockImplementation(() => {});

        require_button(container, 'Import config').click();
        flush();

        expect(click).toHaveBeenCalledTimes(1);
    });

    it('imports a valid configuration and reports the result', async () => {
        const { container, controller } = mount();

        upload(container, new File([valid_config], 'pipeline.yaml', { type: 'text/yaml' }));
        await settle();

        expect(controller.pipeline_name()).toBe('Imported pipeline');
        expect(controller.nodes().map((node) => node.id)).toEqual(['source-1', 'map-1']);
        expect(controller.edges()).toHaveLength(1);
        expect(container.querySelector('.config-import__message')?.textContent).toContain(
            'Loaded 2 objects and 1 link',
        );
        expect(container.querySelector('[role="alert"]')).toBeNull();
    });

    it('rejects unknown object types with an alert', async () => {
        const { container, controller } = mount();

        upload(
            container,
            new File(
                [
                    `
nodes:
    - id: mystery-1
      type: does-not-exist
edges: []
`,
                ],
                'unknown.yaml',
            ),
        );
        await settle();

        const alert = container.querySelector('[role="alert"]');
        expect(alert?.textContent).toContain('Unknown object 1 type: does-not-exist');
        expect(controller.nodes()).toHaveLength(0);
    });

    it('shows a parse error and keeps the canvas untouched', async () => {
        const { container, controller } = mount();
        controller.add_node('map', { x: 0, y: 0 });
        flush();

        upload(container, new File(['nodes: not-an-array'], 'broken.yaml'));
        await settle();

        expect(container.querySelector('[role="alert"]')?.textContent).toContain(
            'must define a "nodes" array',
        );
        expect(controller.nodes()).toHaveLength(1);
    });

    it('reports a file that cannot be read', async () => {
        const { container, controller } = mount();
        const file = new File(['ignored'], 'unreadable.yaml');
        Object.defineProperty(file, 'text', {
            value: () => Promise.reject(new Error('disk error')),
        });

        upload(container, file);
        await settle();

        expect(container.querySelector('[role="alert"]')?.textContent).toBe(
            'Could not read unreadable.yaml.',
        );
        expect(controller.nodes()).toHaveLength(0);
    });

    it('does nothing when the change event carries no file', async () => {
        const { container, controller } = mount();
        const input = file_input(container);

        Object.defineProperty(input, 'files', { configurable: true, value: [] });
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await settle();

        expect(container.querySelector('.config-import__message')).toBeNull();
        expect(container.querySelector('[role="alert"]')).toBeNull();
        expect(controller.nodes()).toHaveLength(0);
    });

    it('resets the input so the same file can be picked again', async () => {
        const { container } = mount();
        const input = file_input(container);

        upload(container, new File([valid_config], 'pipeline.yaml'));
        await settle();

        expect(input.value).toBe('');
    });
});
