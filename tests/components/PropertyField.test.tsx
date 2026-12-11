import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import PropertyField from '../../src/components/PropertyField';
import type { PropertyDefinition, PropertyIssue } from '../../src/domain/object-type';
import { make_node, make_type } from '../support/factories';

const disposers: Array<() => void> = [];

const field_type = make_type({
    type: 'field-test',
    required: [{ name: 'expression', type: 'text' }],
});

function mount(
    property: PropertyDefinition,
    options: { value?: unknown; issue?: PropertyIssue } = {},
) {
    const on_change = vi.fn();
    const node = make_node(
        'node',
        field_type,
        { x: 0, y: 0 },
        options.value === undefined ? {} : { [property.name]: options.value },
    );
    const container = document.createElement('div');
    document.body.append(container);

    disposers.push(
        render(
            () => (
                <PropertyField
                    node={() => node}
                    property={property}
                    issue={() => options.issue}
                    on_change={on_change}
                />
            ),
            container,
        ),
    );
    flush();

    return {
        container,
        field: container.querySelector<HTMLElement>('.property-field')!,
        on_change,
    };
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

describe('PropertyField text inputs', () => {
    it('renders a string input with its label, value and placeholder', () => {
        const { container } = mount(
            {
                name: 'path',
                label: 'Path',
                type: 'string',
                placeholder: './data.json',
            },
            { value: './input.json' },
        );
        const input = container.querySelector<HTMLInputElement>('input.property-input')!;

        expect(input.type).toBe('text');
        expect(input.value).toBe('./input.json');
        expect(input.placeholder).toBe('./data.json');
        expect(container.querySelector('.property-field__label')?.textContent).toBe('Path');
    });

    it('associates the label with its control', () => {
        const { container } = mount({ name: 'path', label: 'Path', type: 'text' });
        const label = container.querySelector<HTMLLabelElement>('.property-field__label')!;
        const textarea = container.querySelector<HTMLTextAreaElement>('textarea')!;

        expect(label.htmlFor).not.toBe('');
        expect(label.htmlFor).toBe(textarea.id);
    });

    it('reports string edits', () => {
        const { container, on_change } = mount({ name: 'path', type: 'string' });
        const input = container.querySelector<HTMLInputElement>('input.property-input')!;

        type_into(input, '/tmp/out.json');

        expect(on_change).toHaveBeenCalledWith('path', '/tmp/out.json');
    });

    it('renders a password input and never shows the value in a textarea', () => {
        const { container } = mount({ name: 'secret', type: 'password' }, { value: 'hunter2' });
        const input = container.querySelector<HTMLInputElement>('input.property-input')!;

        expect(input.type).toBe('password');
        expect(input.value).toBe('hunter2');
        expect(container.querySelector('textarea')).toBeNull();
    });

    it('renders a number input with bounds and step', () => {
        const { container } = mount(
            { name: 'timeout', type: 'number', min: 100, max: 5000, step: 50 },
            { value: 250 },
        );
        const input = container.querySelector<HTMLInputElement>('input.property-input')!;

        expect(input.type).toBe('number');
        expect(input.value).toBe('250');
        expect(input.min).toBe('100');
        expect(input.max).toBe('5000');
        expect(input.step).toBe('50');
    });

    it('reports number edits as text so the domain can coerce them', () => {
        const { container, on_change } = mount({ name: 'timeout', type: 'number' });
        const input = container.querySelector<HTMLInputElement>('input.property-input')!;

        type_into(input, '42');

        expect(on_change).toHaveBeenCalledWith('timeout', '42');
    });

    it('renders a text textarea with three rows', () => {
        const { container } = mount(
            { name: 'code', type: 'text', placeholder: 'return item;' },
            { value: 'return item;' },
        );
        const textarea = container.querySelector<HTMLTextAreaElement>('textarea')!;

        expect(String(textarea.rows)).toBe('3');
        expect(textarea.value).toBe('return item;');
        expect(textarea.placeholder).toBe('return item;');
        expect(textarea.classList.contains('property-input--code')).toBe(false);
    });

    it('renders a JSON textarea with four rows and code styling', () => {
        const { container } = mount({ name: 'meta', type: 'json' }, { value: '{"ok":true}' });
        const textarea = container.querySelector<HTMLTextAreaElement>('textarea')!;

        expect(String(textarea.rows)).toBe('4');
        expect(textarea.value).toBe('{"ok":true}');
        expect(textarea.classList.contains('property-input--code')).toBe(true);
    });

    it('reports textarea edits', () => {
        const { container, on_change } = mount({ name: 'code', type: 'text' });
        const textarea = container.querySelector<HTMLTextAreaElement>('textarea')!;

        type_into(textarea, 'return item.id;');

        expect(on_change).toHaveBeenCalledWith('code', 'return item.id;');
    });

    it('treats null values as an empty string', () => {
        const { container } = mount({ name: 'note', type: 'string' }, { value: null });
        const input = container.querySelector<HTMLInputElement>('input.property-input')!;

        expect(input.value).toBe('');
    });
});

describe('PropertyField boolean switch', () => {
    it('renders a checkbox switch with the current value and label', () => {
        const { container } = mount(
            { name: 'enabled', label: 'Enabled', type: 'boolean', required: true },
            { value: true },
        );
        const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;

        expect(checkbox.checked).toBe(true);
        expect(container.querySelector('.switch-field__text')?.textContent).toContain('Enabled');
        expect(container.querySelector('.required-mark')).not.toBeNull();
        expect(container.querySelector('textarea')).toBeNull();
        expect(container.querySelector('.property-input')).toBeNull();
    });

    it('reports checked and unchecked changes as booleans', () => {
        const { container, on_change } = mount(
            { name: 'enabled', type: 'boolean' },
            { value: false },
        );
        const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;

        checkbox.checked = true;
        checkbox.dispatchEvent(new Event('change', { bubbles: true }));
        flush();
        expect(on_change).toHaveBeenLastCalledWith('enabled', true);

        checkbox.checked = false;
        checkbox.dispatchEvent(new Event('change', { bubbles: true }));
        flush();
        expect(on_change).toHaveBeenLastCalledWith('enabled', false);
    });

    it('treats a missing value as unchecked', () => {
        const { container } = mount({ name: 'enabled', type: 'boolean' });

        expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(
            false,
        );
    });
});

describe('PropertyField select', () => {
    it('offers a not-set option for optional selects', () => {
        const { container } = mount({
            name: 'mode',
            type: 'select',
            options: ['alpha', 'beta'],
        });
        const select = container.querySelector<HTMLSelectElement>('select')!;

        expect([...select.options].map((option) => option.value)).toEqual(['', 'alpha', 'beta']);
        expect(select.options[0].textContent).toBe('— not set —');
    });

    it('offers a choose prompt for required selects without a value', () => {
        const { container } = mount({
            name: 'mode',
            type: 'select',
            required: true,
            options: ['alpha'],
        });
        const select = container.querySelector<HTMLSelectElement>('select')!;

        expect(select.options[0].textContent).toBe('Choose…');
    });

    it('hides the prompt once a required select has a value', () => {
        const { container } = mount(
            { name: 'mode', type: 'select', required: true, options: ['alpha', 'beta'] },
            { value: 'beta' },
        );
        const select = container.querySelector<HTMLSelectElement>('select')!;

        expect([...select.options].map((option) => option.value)).toEqual(['alpha', 'beta']);
        expect(select.value).toBe('beta');
    });

    it('reports select changes', () => {
        const { container, on_change } = mount({
            name: 'mode',
            type: 'select',
            options: ['alpha', 'beta'],
        });
        const select = container.querySelector<HTMLSelectElement>('select')!;

        select.value = 'beta';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        flush();

        expect(on_change).toHaveBeenCalledWith('mode', 'beta');
    });
});

describe('PropertyField annotations', () => {
    it('marks required fields', () => {
        const { container } = mount({ name: 'expression', type: 'text', required: true });

        expect(container.querySelector('.required-mark')?.textContent).toBe('*');
    });

    it('renders the description hint', () => {
        const { container } = mount({
            name: 'expression',
            type: 'text',
            description: 'Returns the output record.',
        });

        expect(container.querySelector('.property-field__hint')?.textContent).toBe(
            'Returns the output record.',
        );
    });

    it('renders an issue message and marks the field invalid', () => {
        const { container, field } = mount(
            { name: 'expression', type: 'text' },
            { issue: { key: 'expression', message: 'Expression is required.' } },
        );

        expect(container.querySelector('.property-field__error')?.textContent).toBe(
            'Expression is required.',
        );
        expect(field.dataset.invalid).toBe('');
    });

    it('leaves valid fields unmarked', () => {
        const { field, container } = mount({ name: 'expression', type: 'text' });

        expect(field.dataset.invalid).toBeUndefined();
        expect(container.querySelector('.property-field__error')).toBeNull();
    });
});
