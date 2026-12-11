import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import NodeCard from '../../src/components/NodeCard';
import type { PipelineNode } from '../../src/domain/node';
import { PIPELINE_NODE_HEIGHT } from '../../src/domain/graph';
import { make_node, make_type } from '../support/factories';

const disposers: Array<() => void> = [];

const transform_type = make_type({
    type: 'map',
    name: 'Map',
    description: 'Maps fields.',
    required: [{ name: 'expression', type: 'text' }],
    inputs: { min: 1, max: 2 },
    outputs: { min: 1, max: 2 },
});

const builtin_type = make_type({
    type: 'builtin.source',
    name: 'Source',
    description: 'Entry point.',
    builtin: true,
    inputs: { min: 0, max: 0 },
    outputs: { min: 0, max: 1 },
});

interface Options {
    node?: PipelineNode;
    input_links?: number;
    output_links?: number;
    issues?: Array<{ key: string; message: string }>;
    selected?: boolean;
    drag_enabled?: boolean;
    link_source?: boolean;
    can_delete?: boolean;
}

function mount(options: Options = {}) {
    const node = options.node ?? make_node('node', transform_type, { x: 10, y: 20 });
    const on_select = vi.fn();
    const on_move = vi.fn();
    const on_delete = vi.fn();
    const container = document.createElement('div');
    document.body.append(container);

    disposers.push(
        render(
            () => (
                <NodeCard
                    node={() => node}
                    input_links={options.input_links ?? 0}
                    output_links={options.output_links ?? 0}
                    issues={options.issues ?? []}
                    selected={options.selected ?? false}
                    drag_enabled={options.drag_enabled ?? true}
                    link_source={options.link_source ?? false}
                    can_delete={options.can_delete ?? true}
                    to_content_point={(x, y) => ({ x, y })}
                    on_select={on_select}
                    on_move={on_move}
                    on_delete={on_delete}
                />
            ),
            container,
        ),
    );
    flush();

    return {
        container,
        card: container.querySelector<HTMLElement>('.node-card')!,
        on_select,
        on_move,
        on_delete,
        node,
    };
}

afterEach(() => {
    for (const dispose of disposers.splice(0)) {
        dispose();
    }
    document.body.innerHTML = '';
});

describe('NodeCard', () => {
    it('shows the label, type, parameters and position', () => {
        const { card, container } = mount({
            node: make_node('node', transform_type, { x: 42, y: 84 }, { expression: 'item.id' }),
        });

        expect(card.style.left).toBe('42px');
        expect(card.style.top).toBe('84px');
        expect(container.querySelector('.node-card__label')?.textContent).toBe('node');
        expect(container.querySelector('.node-card__type')?.textContent).toBe('Map');
        expect(container.querySelector('.node-card__param-key')?.textContent).toBe('expression');
        expect(container.querySelector('.node-card__param-value')?.textContent).toBe('item.id');
    });

    it('grows the card to fit a tall parameter list', () => {
        const many = make_type({
            type: 'many',
            name: 'Many',
            description: 'Many fields.',
            required: Array.from({ length: 8 }, (_, index) => ({
                name: `field_${index}`,
                type: 'text' as const,
            })),
        });
        const node = make_node(
            'node',
            many,
            { x: 0, y: 0 },
            Object.fromEntries(
                Array.from({ length: 8 }, (_, index) => [`field_${index}`, `value ${index}`]),
            ),
        );
        const { card, container } = mount({ node });

        expect(card.style.height).toBe(`${node.card_height}px`);
        expect(Number.parseFloat(card.style.height)).toBeGreaterThan(PIPELINE_NODE_HEIGHT);
        expect(container.querySelectorAll('.node-card__param')).toHaveLength(8);
    });

    it('lists every configured parameter, including optional ones', () => {
        const with_optional = make_type({
            type: 'configured',
            name: 'Configured',
            description: 'Configured object.',
            required: [{ name: 'expression', type: 'text' }],
            optional: [
                { name: 'limit', type: 'number' },
                { name: 'verbose', type: 'boolean' },
            ],
        });
        const { container } = mount({
            node: make_node(
                'node',
                with_optional,
                { x: 0, y: 0 },
                {
                    expression: 'item.id',
                    limit: 3,
                    verbose: true,
                },
            ),
        });
        const keys = [...container.querySelectorAll('.node-card__param-key')].map(
            (element) => element.textContent,
        );
        const values = [...container.querySelectorAll('.node-card__param-value')].map(
            (element) => element.textContent,
        );

        expect(keys).toEqual(['expression', 'limit', 'verbose']);
        expect(values).toEqual(['item.id', '3', 'true']);
    });

    it('shows the slot capacity and marks multi-slot types', () => {
        const multi = mount();
        const multi_badge = multi.container.querySelector('.node-card__slots')!;

        expect(multi.card.classList.contains('node-card--multi')).toBe(true);
        expect(multi_badge.textContent?.trim()).toBe(transform_type.slot_badge);
        expect(multi_badge.classList.contains('is-multi')).toBe(true);

        const single = make_type({
            type: 'single',
            name: 'Single',
            description: 'One slot per direction.',
            inputs: { min: 1, max: 1 },
            outputs: { min: 1, max: 1 },
        });
        const single_mount = mount({ node: make_node('single', single) });
        const single_badge = single_mount.container.querySelector('.node-card__slots')!;

        expect(single_mount.card.classList.contains('node-card--multi')).toBe(false);
        expect(single_badge.textContent?.trim()).toBe('1→1');
        expect(single_badge.classList.contains('is-multi')).toBe(false);
    });

    it('uses a placeholder when there are no properties', () => {
        const { container } = mount({
            node: make_node('node', make_type({ required: [], optional: [] })),
        });

        expect(container.querySelector('.node-card__summary')?.textContent).toBe('No properties');
    });

    it('draws capacity slots and marks linked slots as used', () => {
        const { card } = mount({ input_links: 1, output_links: 2 });
        const inputs = card.querySelectorAll('.port--input');
        const outputs = card.querySelectorAll('.port--output');

        expect(inputs).toHaveLength(2);
        expect(outputs).toHaveLength(2);
        expect(inputs[0].classList.contains('port--empty')).toBe(false);
        expect(inputs[1].classList.contains('port--empty')).toBe(true);
        expect([...outputs].every((port) => !port.classList.contains('port--empty'))).toBe(true);
    });

    it('marks selected and link-source states', () => {
        const { card } = mount({ selected: true, link_source: true });

        expect(card.classList.contains('is-selected')).toBe(true);
        expect(card.classList.contains('is-link-source')).toBe(true);
    });

    it('reserves an issue row without changing the card height', () => {
        const clean = mount();
        const invalid = mount({
            issues: [{ key: 'expression', message: 'Expression is required.' }],
        });

        expect(clean.container.querySelector('.node-card__issue')).not.toBeNull();
        expect(clean.container.querySelector('.node-card__warning')).toBeNull();
        expect(invalid.container.querySelector('.node-card__warning')).not.toBeNull();
        expect(invalid.card.style.height).toBe(clean.card.style.height);
        expect(invalid.card.style.height).toBe(`${clean.node.card_height}px`);
    });

    it('summarizes issues and marks the card invalid', () => {
        const issues = [
            { key: 'expression', message: 'Expression is required.' },
            { key: 'inputs', message: 'Needs an input.' },
        ];
        const { card, container } = mount({ issues });

        expect(card.classList.contains('is-invalid')).toBe(true);
        expect(container.querySelector('.node-card__warning')?.textContent).toBe('2 issues');
    });

    it('uses the singular for one issue', () => {
        const { container } = mount({
            issues: [{ key: 'expression', message: 'Expression is required.' }],
        });

        expect(container.querySelector('.node-card__warning')?.textContent).toBe('1 issue');
    });

    it('lists the issue messages in a hover popover', () => {
        const issues = [
            { key: 'expression', message: 'Expression is required.' },
            { key: 'inputs', message: 'Needs an input.' },
        ];
        const { container } = mount({ issues });
        const warning = container.querySelector<HTMLElement>('.node-card__warning')!;
        const popover = container.querySelector<HTMLElement>('.node-card__issue-popover')!;

        expect(popover.getAttribute('role')).toBe('tooltip');
        expect(warning.getAttribute('aria-describedby')).toBe(popover.id);
        expect(popover.textContent).toContain('2 issues');
        expect(popover.textContent).toContain('Expression is required.');
        expect(popover.textContent).toContain('Needs an input.');
    });

    it('calls out a cycle explicitly', () => {
        const { card, container } = mount({
            issues: [{ key: 'cycle', message: 'Part of a cycle.' }],
        });

        expect(card.classList.contains('is-invalid')).toBe(true);
        expect(container.querySelector('.node-card__warning')?.textContent).toBe('Cycle detected');
    });

    it('selects the object when clicked', () => {
        const { card, on_select } = mount();

        card.click();
        flush();

        expect(on_select).toHaveBeenCalledWith('node');
    });

    it('stops moving when the pointer drag is cancelled', () => {
        const { card, on_move } = mount();
        const header = card.querySelector<HTMLElement>('.node-card__header')!;

        header.dispatchEvent(
            new PointerEvent('pointerdown', {
                bubbles: true,
                button: 0,
                clientX: 10,
                clientY: 20,
                pointerId: 1,
            }),
        );
        header.dispatchEvent(
            new PointerEvent('pointermove', {
                bubbles: true,
                clientX: 50,
                clientY: 60,
                pointerId: 1,
            }),
        );
        flush();

        expect(on_move).toHaveBeenCalledTimes(1);

        header.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1 }));
        header.dispatchEvent(
            new PointerEvent('pointermove', {
                bubbles: true,
                clientX: 90,
                clientY: 100,
                pointerId: 1,
            }),
        );
        flush();

        expect(on_move).toHaveBeenCalledTimes(1);
    });

    it('deletes the object without selecting it', () => {
        const { container, on_select, on_delete } = mount();
        const delete_button = container.querySelector<HTMLButtonElement>('.node-card__delete')!;

        delete_button.click();
        flush();

        expect(on_delete).toHaveBeenCalledWith('node');
        expect(on_select).not.toHaveBeenCalled();
    });

    it('hides the delete button when deletion is unavailable', () => {
        const { container } = mount({ can_delete: false });

        expect(container.querySelector('.node-card__delete')).toBeNull();
    });

    it('renders built-in endpoints without a delete button', () => {
        const { card, container } = mount({
            node: make_node('builtin', builtin_type),
        });

        expect(card.classList.contains('node-card--endpoint')).toBe(true);
        expect(container.querySelector('.node-card__delete')).toBeNull();
    });

    it('omits ports that the object type does not support', () => {
        const { card } = mount({ node: make_node('builtin', builtin_type) });

        expect(card.querySelectorAll('.port--input')).toHaveLength(0);
        expect(card.querySelectorAll('.port--output')).toHaveLength(1);
    });
});
