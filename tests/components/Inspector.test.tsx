import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import Inspector from '../../src/components/Inspector';
import { create_pipeline_controller, type PipelineController } from '../../src/domain/pipeline';
import type { PipelineNode } from '../../src/domain/node';
import type { PropertyIssue } from '../../src/domain/object-type';
import { make_node, make_type } from '../support/factories';
import { require_button } from '../support/dom';

const disposers: Array<() => void> = [];

function mount(controller: PipelineController) {
    const container = document.createElement('div');
    document.body.append(container);
    disposers.push(render(() => <Inspector controller={controller} />, container));
    flush();

    return container;
}

function mount_real() {
    const controller = create_pipeline_controller();
    const container = mount(controller);

    return { container, controller };
}

/**
 * The real controller never holds built-in endpoint nodes, so the inspector's
 * endpoint fallback is exercised through the smallest controller surface it
 * actually reads.
 */
function fake_controller(node: PipelineNode, issues: PropertyIssue[] = []): PipelineController {
    return {
        selected_node: () => node,
        node_issues: () => issues,
        link_counts: () => new Map(),
        select_node: vi.fn(),
        rename_node: vi.fn(),
        update_property: vi.fn(),
        delete_node: vi.fn(),
    } as unknown as PipelineController;
}

function type_into(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    element.value = value;
    element.dispatchEvent(new Event('input', { bubbles: true }));
    flush();
}

afterEach(() => {
    for (const dispose of disposers.splice(0)) {
        dispose();
    }
    document.body.innerHTML = '';
});

describe('Inspector selection', () => {
    it('renders nothing while no object is selected', () => {
        const { container } = mount_real();

        expect(container.querySelector('.inspector')).toBeNull();
    });

    it('shows the selected object type, role and slot summary', () => {
        const { container, controller } = mount_real();
        const node = controller.add_node('map', { x: 0, y: 0 })!;
        flush();

        const inspector = container.querySelector('.inspector')!;
        expect(inspector).not.toBeNull();
        expect(inspector.querySelector('.inspector__icon')?.textContent).toBe('⇄');
        expect(inspector.querySelector('.inspector__eyebrow')?.textContent).toBe(
            `transform · ${node.object_type.slot_summary}`,
        );
        expect(inspector.querySelector('h2')?.textContent).toBe('Map Fields');
        expect(inspector.querySelector('.inspector__name-input')).not.toBeNull();
    });

    it('closes when the close button is clicked', () => {
        const { container, controller } = mount_real();
        controller.add_node('map', { x: 0, y: 0 });
        flush();

        container.querySelector<HTMLButtonElement>('.inspector__header .icon-button')!.click();
        flush();

        expect(controller.selected_id()).toBeNull();
        expect(container.querySelector('.inspector')).toBeNull();
    });

    it('ignores clicks inside the panel so the canvas does not deselect', () => {
        const { container, controller } = mount_real();
        controller.add_node('map', { x: 0, y: 0 });
        flush();
        const inspector = container.querySelector<HTMLElement>('.inspector')!;

        const event = new MouseEvent('click', { bubbles: true });
        inspector.dispatchEvent(event);
        flush();

        expect(event.defaultPrevented).toBe(false);
        expect(controller.selected_id()).not.toBeNull();
    });
});

describe('Inspector editing', () => {
    it('renames the selected object', () => {
        const { container, controller } = mount_real();
        const node = controller.add_node('map', { x: 0, y: 0 })!;
        flush();

        type_into(
            container.querySelector<HTMLInputElement>('.inspector__name-input')!,
            'Cleanup map',
        );

        expect(controller.node_by_id(node.id)?.label).toBe('Cleanup map');
    });

    it('updates a required property through its field', () => {
        const { container, controller } = mount_real();
        const node = controller.add_node('map', { x: 0, y: 0 })!;
        flush();
        const textarea = container.querySelector<HTMLTextAreaElement>(
            '.inspector__section textarea',
        )!;

        type_into(textarea, 'item.payload');

        expect(controller.node_by_id(node.id)?.properties.expression).toBe('item.payload');
    });

    it('lists required and optional sections', () => {
        const { container, controller } = mount_real();
        controller.add_node('map', { x: 0, y: 0 });
        flush();

        const titles = [...container.querySelectorAll('.inspector__section h3')].map(
            (heading) => heading.textContent,
        );
        expect(titles).toEqual(['Ports', 'Required', 'Optional']);
    });

    it('omits empty property sections', () => {
        const custom = make_type({
            type: 'required-only',
            required: [{ name: 'value', type: 'string' }],
            optional: [],
        });
        const container = mount(fake_controller(make_node('custom', custom)));

        const titles = [...container.querySelectorAll('.inspector__section h3')].map(
            (heading) => heading.textContent,
        );
        expect(titles).toEqual(['Ports', 'Required']);
    });

    it('deletes the selected object', () => {
        const { container, controller } = mount_real();
        controller.add_node('map', { x: 0, y: 0 });
        flush();

        require_button(container, 'Delete object').click();
        flush();

        expect(controller.nodes()).toHaveLength(0);
        expect(controller.selected_id()).toBeNull();
        expect(container.querySelector('.inspector')).toBeNull();
    });
});

describe('Inspector validation', () => {
    it('summarizes issues without removing the object', () => {
        const { container, controller } = mount_real();
        controller.add_node('map', { x: 0, y: 0 });
        flush();

        const alert = container.querySelector('.inspector__alert');
        expect(alert?.textContent).toContain('2 issues');
        expect(alert?.textContent).toContain('still placed on the canvas');
        expect(controller.nodes()).toHaveLength(1);
    });

    it('shows port counts and their minimums', () => {
        const { container, controller } = mount_real();
        controller.add_node('map', { x: 0, y: 0 });
        flush();

        const ports = container.querySelector('.inspector__ports');
        expect(ports?.textContent).toContain('Inputs 0/1 (min 1)');
        expect(ports?.textContent).toContain('Outputs 0/1 (min 1)');
    });

    it('shows no minimum suffix for optional slots', () => {
        const { container, controller } = mount_real();
        controller.add_node('http-source', { x: 0, y: 0 });
        flush();

        const ports = container.querySelector('.inspector__ports');
        expect(ports?.textContent).toContain('Inputs 0/0');
        expect(ports?.textContent).toContain('Outputs 0/1');
        expect(ports?.textContent).not.toContain('(min');
    });

    it('renders field-level issues next to the property', () => {
        const { container, controller } = mount_real();
        controller.add_node('delay', { x: 0, y: 0 });
        flush();
        // Delay requires duration_ms, which has no default and starts at 0; force
        // an invalid value through the controller to exercise the error row.
        const node = controller.nodes()[0];
        controller.update_property(node.id, 'duration_ms', 'not-a-number');
        flush();

        expect(container.querySelector('.property-field__error')?.textContent).toBe(
            'Enter a valid number.',
        );
        expect(container.querySelector('.property-field')?.getAttribute('data-invalid')).toBe('');
    });
});

describe('Inspector built-in endpoints', () => {
    it('shows the endpoint description without editable fields', () => {
        const builtin = make_type({
            type: 'builtin.source',
            name: 'Source',
            description: 'The pipeline entry point.',
            builtin: true,
            inputs: { min: 0, max: 0 },
            outputs: { min: 0, max: 1 },
        });
        const controller = fake_controller(make_node('source', builtin));
        const container = mount(controller);

        expect(container.querySelector('.inspector__empty')?.textContent).toContain(
            'The pipeline entry point.',
        );
        expect(container.querySelector('.inspector__name-input')).toBeNull();
        expect(container.querySelector('.inspector__section')).toBeNull();
        expect(container.querySelector('button.button--danger')).toBeNull();
    });

    it('keeps built-in selections read-only even when they report issues', () => {
        const builtin = make_type({
            type: 'builtin.sink',
            name: 'Sink',
            description: 'The pipeline exit point.',
            builtin: true,
            inputs: { min: 0, max: 1 },
            outputs: { min: 0, max: 0 },
        });
        const controller = fake_controller(make_node('sink', builtin), [
            { key: 'inputs', message: 'Needs an input.' },
        ]);
        const container = mount(controller);

        expect(container.querySelector('.inspector__alert')).toBeNull();
        expect(container.querySelector('.inspector__empty')?.textContent).toContain(
            'The pipeline exit point.',
        );
    });
});
