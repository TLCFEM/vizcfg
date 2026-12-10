import { afterEach, describe, expect, it } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import Palette from './Palette';
import { NODE_TYPE_MIME } from './drag-drop';
import { object_type_registry } from '../domain/object-type';

const disposers: Array<() => void> = [];

function mount(): HTMLElement {
    const container = document.createElement('div');
    document.body.append(container);
    disposers.push(render(() => <Palette />, container));
    flush();

    return container;
}

afterEach(() => {
    for (const dispose of disposers.splice(0)) {
        dispose();
    }
    document.body.innerHTML = '';
});

describe('Palette', () => {
    it('shows the schema name and palette count', () => {
        const container = mount();

        expect(container.textContent).toContain(object_type_registry.schema_name);
        expect(container.querySelector('.palette__count')?.textContent).toBe(
            String(object_type_registry.palette_types().length),
        );
    });

    it('renders one branch per role with its object types', () => {
        const container = mount();
        const branches = [...container.querySelectorAll('.palette-branch__text')].map(
            (element) => element.textContent,
        );

        expect(branches).toEqual(['Sources', 'Transforms', 'Sinks']);
        expect(container.querySelectorAll('.palette-item').length).toBe(
            object_type_registry.palette_types().length,
        );
    });

    it('lists objects in role-group order inside each group', () => {
        const container = mount();
        const labels = [...container.querySelectorAll('.palette-item__text')].map(
            (element) => element.textContent,
        );
        const expected = object_type_registry
            .role_groups()
            .flatMap((group) => group.types.map((object_type) => object_type.name));

        expect(labels).toEqual(expected);
    });

    it('starts a drag with the object type id', () => {
        const container = mount();
        const item = container.querySelector<HTMLElement>('.palette-item__body')!;
        const stored = new Map<string, string>();
        const data_transfer = {
            effectAllowed: 'none',
            setData(type: string, value: string) {
                stored.set(type, value);
            },
            getData(type: string) {
                return stored.get(type) ?? '';
            },
        } as unknown as DataTransfer;
        const event = new Event('dragstart', { bubbles: true });
        Object.defineProperty(event, 'dataTransfer', { value: data_transfer });

        item.dispatchEvent(event);

        expect(stored.get(NODE_TYPE_MIME)).toBe(object_type_registry.role_groups()[0].types[0].id);
    });

    it('does not render built-in endpoint types', () => {
        const container = mount();
        const labels = [...container.querySelectorAll('.palette-item__text')].map(
            (element) => element.textContent,
        );

        expect(labels).not.toContain('Source');
        expect(labels).not.toContain('Sink');
    });
});
