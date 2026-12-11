import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import ExportDialog from '../../src/components/ExportDialog';
import { create_pipeline_controller, type PipelineController } from '../../src/domain/pipeline';
import { find_button } from '../support/dom';

const disposers: Array<() => void> = [];

function mount(controller: PipelineController) {
    const container = document.createElement('div');
    document.body.append(container);
    disposers.push(render(() => <ExportDialog controller={controller} />, container));
    flush();

    return container;
}

function make_controller(): PipelineController {
    const controller = create_pipeline_controller();
    controller.set_pipeline_name('Demo pipeline');
    controller.add_node('map', { x: 0, y: 0 });
    flush();

    return controller;
}

/** Ark mounts dialog content lazily through a portal. */
async function open(container: HTMLElement): Promise<HTMLElement> {
    find_button(container, 'Export config')!.click();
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

afterEach(() => {
    for (const dispose of disposers.splice(0)) {
        dispose();
    }
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('ExportDialog', () => {
    it('renders a trigger without mounting the dialog content', () => {
        const container = mount(make_controller());

        expect(find_button(container, 'Export config')).toBeDefined();
        expect(document.querySelector('.dialog-content')).toBeNull();
    });

    it('shows the generated graph YAML by default', async () => {
        const controller = make_controller();
        const container = mount(controller);
        const dialog = await open(container);
        const code = dialog.querySelector('.dialog-code')?.textContent;

        expect(dialog.textContent).toContain('Generated configuration');
        expect(code).toContain('name: Demo pipeline');
        expect(code).toContain('nodes:');
        expect(code).toContain('edges:');
        expect(
            dialog.querySelector<HTMLInputElement>('input[name="export-format"]:checked')?.value,
        ).toBe('graph');
    });

    it('offers both export modes with descriptions', async () => {
        const container = mount(make_controller());
        const dialog = await open(container);

        expect(dialog.textContent).toContain('Export mode');
        expect(dialog.textContent).toContain('Flat nodes and edges');
        expect(dialog.textContent).toContain('Nested sections for existing configuration layouts');
        expect(dialog.querySelectorAll('input[name="export-format"]')).toHaveLength(2);
    });

    it('switches to the nested document shape', async () => {
        const container = mount(make_controller());
        const dialog = await open(container);
        const nested = dialog.querySelector<HTMLInputElement>(
            'input[name="export-format"][value="nested"]',
        )!;

        nested.checked = true;
        nested.dispatchEvent(new Event('change', { bubbles: true }));
        flush();

        const code = dialog.querySelector('.dialog-code')?.textContent;
        expect(code).toContain('map:');
        expect(code).not.toContain('nodes:');
        expect(dialog.textContent).toContain('Download pipeline-nested.yaml');
    });

    it('copies the YAML to the clipboard and confirms it', async () => {
        const write_text = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: write_text },
        });
        const container = mount(make_controller());
        const dialog = await open(container);

        find_button(dialog, 'Copy YAML')!.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
        flush();

        expect(write_text).toHaveBeenCalledTimes(1);
        expect(write_text.mock.calls[0][0]).toContain('name: Demo pipeline');
        expect(find_button(dialog, 'Copied')).toBeDefined();
    });

    it('restarts the copied confirmation when copying again', async () => {
        const write_text = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: write_text },
        });
        const container = mount(make_controller());
        const dialog = await open(container);

        find_button(dialog, 'Copy YAML')!.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
        flush();
        find_button(dialog, 'Copied')!.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
        flush();

        expect(write_text).toHaveBeenCalledTimes(2);
        expect(find_button(dialog, 'Copied')).toBeDefined();
    });

    it('stays quiet when the clipboard rejects', async () => {
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
        });
        const container = mount(make_controller());
        const dialog = await open(container);

        find_button(dialog, 'Copy YAML')!.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
        flush();

        expect(find_button(dialog, 'Copy YAML')).toBeDefined();
        expect(find_button(dialog, 'Copied')).toBeUndefined();
    });

    it('downloads the YAML as a file and revokes the object URL', async () => {
        const create_object_url = vi.fn().mockReturnValue('blob:demo');
        const revoke_object_url = vi.fn();
        vi.stubGlobal('URL', {
            ...URL,
            createObjectURL: create_object_url,
            revokeObjectURL: revoke_object_url,
        });
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
        const container = mount(make_controller());
        const dialog = await open(container);

        find_button(dialog, 'Download pipeline.yaml')!.click();
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(create_object_url).toHaveBeenCalledTimes(1);
        expect(create_object_url.mock.calls[0][0]).toBeInstanceOf(Blob);
        expect(click).toHaveBeenCalledTimes(1);
        expect(revoke_object_url).toHaveBeenCalledWith('blob:demo');
    });
});
