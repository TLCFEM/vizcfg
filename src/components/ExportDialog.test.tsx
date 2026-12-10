import { afterEach, describe, expect, it } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import ExportDialog from './ExportDialog';
import { create_pipeline_controller } from '../domain/pipeline';
import { ObjectTypeRegistry, parse_pipeline_schema } from '../domain/object-type';
import pal_schema_source from '../examples/pal-schema.yaml?raw';

const disposers: Array<() => void> = [];

function mount() {
    const registry = new ObjectTypeRegistry(parse_pipeline_schema(pal_schema_source));
    const controller = create_pipeline_controller(registry);
    controller.add_node('input_stream', { x: 200, y: 200 });
    const container = document.createElement('div');
    document.body.append(container);
    disposers.push(render(() => <ExportDialog controller={controller} />, container));
    flush();

    return { container };
}

afterEach(() => {
    for (const dispose of disposers.splice(0)) {
        dispose();
    }
    document.body.innerHTML = '';
});

async function open(container: HTMLElement): Promise<HTMLElement> {
    container.querySelector('button')!.click();
    flush();

    for (let attempt = 0; attempt < 20; attempt += 1) {
        const dialog = document.querySelector<HTMLElement>('.dialog-content');
        if (dialog) {
            await new Promise((resolve) => setTimeout(resolve, 20));
            flush();
            return dialog;
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
        flush();
    }

    throw new Error('Export dialog did not open.');
}

describe('ExportDialog', () => {
    it('offers graph and nested modes and previews the selection', async () => {
        const { container } = mount();
        const dialog = await open(container);
        const radios = [...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]')];

        expect(dialog.textContent).toContain('Graph');
        expect(dialog.textContent).toContain('Nested');
        expect(radios).toHaveLength(2);
        expect(radios[0].checked).toBe(true);

        const preview = dialog.querySelector('.dialog-code')!;
        expect(preview.textContent).toContain('nodes:');
        expect(preview.textContent).not.toContain('search_orchestrator:');

        radios[1].checked = true;
        radios[1].dispatchEvent(new Event('change', { bubbles: true }));
        flush();

        expect(preview.textContent).toContain('search_orchestrator:');
        expect(preview.textContent).toContain('input_stream:');
        expect(dialog.textContent).toContain('Download pipeline-nested.yaml');
    });
});
