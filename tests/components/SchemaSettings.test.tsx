import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import SchemaSettings from '../../src/components/SchemaSettings';
import { create_schema_controller } from '../../src/domain/schema';
import { create_pipeline_controller } from '../../src/domain/pipeline';
import { require_button } from '../support/dom';

const disposers: Array<() => void> = [];

function mount() {
    const schema = create_schema_controller();
    const controller = create_pipeline_controller(schema.registry);
    const container = document.createElement('div');
    document.body.append(container);
    disposers.push(
        render(() => <SchemaSettings schema={schema} controller={controller} />, container),
    );
    flush();

    return { container, schema, controller };
}

function schema_select(container: HTMLElement): HTMLSelectElement {
    return container.querySelector<HTMLSelectElement>('.settings-schema__select')!;
}

afterEach(() => {
    for (const dispose of disposers.splice(0)) {
        dispose();
    }
    document.body.innerHTML = '';
});

describe('SchemaSettings', () => {
    it('shows the active schema and offers schema sources', () => {
        const { container } = mount();
        const file_input = container.querySelector<HTMLInputElement>('input[type="file"]');
        const select = schema_select(container);

        expect(container.textContent).toContain('Object schema');
        expect(container.textContent).toContain('Default pipeline schema');
        expect(container.textContent).toContain('Load schema');
        expect([...select.options].map((option) => option.value)).toEqual([
            '',
            'default',
            'metaschema',
            'pal',
            'custom',
        ]);
        expect(select.textContent).toContain('Default schema');
        expect(select.textContent).toContain('Metaschema');
        expect(select.textContent).toContain('PAL schema');
        expect(select.textContent).toContain('Custom file');
        expect(file_input).not.toBeNull();
        expect(file_input?.accept).toContain('.yaml');
        expect(require_button(container, 'Restore default')).toBeDefined();
    });

    it('loads the bundled PAL schema when chosen from the dropdown', async () => {
        const { container, schema, controller } = mount();

        expect(controller.add_node('input_stream', { x: 200, y: 200 })).toBeUndefined();

        const select = schema_select(container);
        select.value = 'pal';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        flush();
        await new Promise((resolve) => setTimeout(resolve, 10));
        flush();

        expect(select.value).toBe('');
        expect(schema.info().name).toBe('PAL search schema');
        expect(controller.add_node('input_stream', { x: 200, y: 200 })?.object_type.id).toBe(
            'input_stream',
        );
    });

    it('loads the bundled metaschema when chosen from the dropdown', async () => {
        const { container, schema, controller } = mount();

        const select = schema_select(container);
        select.value = 'metaschema';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        flush();
        await new Promise((resolve) => setTimeout(resolve, 10));
        flush();

        expect(select.value).toBe('');
        expect(schema.info().name).toBe('Schema metaschema');
        expect(schema.info().object_count).toBe(6);
        expect(controller.add_node('object_type', { x: 200, y: 200 })?.object_type.id).toBe(
            'object_type',
        );
    });

    it('restores the default schema when chosen from the dropdown', async () => {
        const { container, schema } = mount();
        schema.load_pal_example();
        flush();
        expect(schema.info().name).toBe('PAL search schema');

        const select = schema_select(container);
        select.value = 'default';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        flush();
        await new Promise((resolve) => setTimeout(resolve, 10));
        flush();

        expect(schema.info().name).toBe('Default pipeline schema');
        expect(schema.info().source).toBe('Default schema');
        expect(select.value).toBe('');
    });

    it('opens the device file picker for a custom schema', () => {
        const { container } = mount();
        const select = schema_select(container);
        const file_input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
        const open_picker = vi.spyOn(file_input, 'click').mockImplementation(() => {});

        select.value = 'custom';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        flush();

        expect(open_picker).toHaveBeenCalledTimes(1);
        expect(select.value).toBe('');
    });

    it('uploads a schema file and drops objects that no longer exist', async () => {
        const { container, schema, controller } = mount();
        const old_map = controller.add_node('map', { x: 200, y: 200 })!;
        flush();
        const source = controller.add_node('http-source', { x: 0, y: 200 })!;
        flush();
        controller.add_link(source.id, old_map.id);
        flush();

        const file = new File(
            [
                `
name: Uploaded schema
objects:
    - type: map
      name: New Map
      description: Uploaded map object.
      inputs:
          min: 1
          max: 1
      outputs:
          min: 1
          max: 1
`,
            ],
            'uploaded.yaml',
            { type: 'text/yaml' },
        );
        const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
        Object.defineProperty(input, 'files', { value: [file] });
        input.dispatchEvent(new Event('change', { bubbles: true }));

        await new Promise((resolve) => setTimeout(resolve, 20));
        flush();

        expect(schema.info().name).toBe('Uploaded schema');
        expect(controller.nodes()).toHaveLength(1);
        expect(controller.nodes()[0].object_type.name).toBe('New Map');
        expect(controller.edges()).toEqual([]);
        expect(container.textContent).toContain('Canvas updated');
        expect(container.textContent).toContain('1 object updated');
        expect(container.textContent).toContain('1 object removed');
    });

    it('loads a schema without touching a canvas when no controller is given', async () => {
        const schema = create_schema_controller();
        const container = document.createElement('div');
        document.body.append(container);
        disposers.push(render(() => <SchemaSettings schema={schema} />, container));
        flush();

        const select = schema_select(container);
        select.value = 'pal';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        flush();
        await new Promise((resolve) => setTimeout(resolve, 10));
        flush();

        expect(schema.info().name).toBe('PAL search schema');
        expect(container.textContent).not.toContain('Canvas updated');
    });

    it('does nothing when the file picker reports no file', async () => {
        const { container, schema } = mount();
        const before = schema.registry();
        const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;

        Object.defineProperty(input, 'files', { configurable: true, value: [] });
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 10));
        flush();

        expect(schema.registry()).toBe(before);
        expect(container.textContent).not.toContain('Could not read');
    });

    it('reports a file that cannot be read', async () => {
        const { container, schema } = mount();
        const before = schema.registry();
        const file = new File(['ignored'], 'unreadable.yaml');
        Object.defineProperty(file, 'text', {
            value: () => Promise.reject(new Error('disk error')),
        });
        const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;

        Object.defineProperty(input, 'files', { configurable: true, value: [file] });
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 20));
        flush();

        expect(container.textContent).toContain('Could not read unreadable.yaml.');
        expect(schema.registry()).toBe(before);
    });

    it('shows a parse error without replacing the library', async () => {
        const { container, schema } = mount();
        const before = schema.registry();

        const file = new File(['objects: not-an-array'], 'broken.yaml', {
            type: 'text/yaml',
        });
        const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
        Object.defineProperty(input, 'files', { value: [file] });
        input.dispatchEvent(new Event('change', { bubbles: true }));

        await new Promise((resolve) => setTimeout(resolve, 20));
        flush();

        expect(schema.registry()).toBe(before);
        expect(container.textContent).toContain('must define an "objects" array');
    });
});
