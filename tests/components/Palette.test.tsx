import { afterEach, describe, expect, it } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import Palette from '../../src/components/Palette';
import { PALETTE_DRAG_END, type PaletteDragDetail } from '../../src/components/drag-drop';
import { object_type_registry } from '../../src/domain/object-type';
import { create_pipeline_controller, type PipelineController } from '../../src/domain/pipeline';
import { create_schema_controller, type SchemaController } from '../../src/domain/schema';

const disposers: Array<() => void> = [];

function mount(schema?: SchemaController, controller?: PipelineController): HTMLElement {
    const container = document.createElement('div');
    document.body.append(container);
    disposers.push(render(() => <Palette schema={schema} controller={controller} />, container));
    flush();

    return container;
}

afterEach(() => {
    for (const dispose of disposers.splice(0)) {
        dispose();
    }
    document.body.classList.remove('is-palette-dragging');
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

    it('marks single-slot and multi-slot objects with capacity badges', () => {
        const container = mount();
        const bodies = [...container.querySelectorAll<HTMLElement>('.palette-item__body')];
        const find = (name: string) =>
            bodies.find((body) => body.querySelector('.palette-item__text')?.textContent === name)!;
        const map = object_type_registry.get('map')!;
        const merge = object_type_registry.get('merge')!;
        const map_body = find(map.name);
        const merge_body = find(merge.name);
        const map_badge = map_body.querySelector('.palette-item__slots')!;
        const merge_badge = merge_body.querySelector('.palette-item__slots')!;

        expect(map_badge.textContent?.trim()).toBe(map.slot_badge);
        expect(map_badge.classList.contains('is-multi')).toBe(false);
        expect(map_body.classList.contains('palette-item__body--multi')).toBe(false);

        expect(merge_badge.textContent?.trim()).toBe(merge.slot_badge);
        expect(merge_badge.classList.contains('is-multi')).toBe(true);
        expect(merge_body.classList.contains('palette-item__body--multi')).toBe(true);
    });

    it('drags an object onto the canvas with pointer events', () => {
        const container = mount();
        const item = container.querySelector<HTMLElement>('.palette-item__body')!;
        const expected = object_type_registry.role_groups()[0].types[0];
        const events: PaletteDragDetail[] = [];
        const listener = (event: Event) => {
            events.push((event as CustomEvent<PaletteDragDetail>).detail);
        };
        window.addEventListener(PALETTE_DRAG_END, listener);

        item.dispatchEvent(
            new PointerEvent('pointerdown', {
                bubbles: true,
                button: 0,
                clientX: 10,
                clientY: 10,
                pointerId: 1,
            }),
        );
        window.dispatchEvent(
            new PointerEvent('pointermove', { clientX: 40, clientY: 30, pointerId: 1 }),
        );

        const ghost = document.querySelector('.palette-drag-ghost');
        expect(ghost).not.toBeNull();
        expect(ghost?.textContent).toContain(expected.name);

        window.dispatchEvent(
            new PointerEvent('pointerup', { clientX: 240, clientY: 180, pointerId: 1 }),
        );

        expect(events).toHaveLength(1);
        expect(events[0].type_id).toBe(expected.id);
        expect(events[0].client_x).toBe(240);
        expect(events[0].client_y).toBe(180);
        expect(events[0].cancelled).toBe(false);
        expect(document.querySelector('.palette-drag-ghost')).toBeNull();
        expect(document.body.classList.contains('is-palette-dragging')).toBe(false);

        window.removeEventListener(PALETTE_DRAG_END, listener);
    });

    it('does not start a drag without pointer movement', () => {
        const container = mount();
        const item = container.querySelector<HTMLElement>('.palette-item__body')!;
        const events: PaletteDragDetail[] = [];
        const listener = (event: Event) => {
            events.push((event as CustomEvent<PaletteDragDetail>).detail);
        };
        window.addEventListener(PALETTE_DRAG_END, listener);

        item.dispatchEvent(
            new PointerEvent('pointerdown', {
                bubbles: true,
                button: 0,
                clientX: 10,
                clientY: 10,
                pointerId: 1,
            }),
        );
        window.dispatchEvent(
            new PointerEvent('pointerup', { clientX: 10, clientY: 10, pointerId: 1 }),
        );

        expect(events).toHaveLength(0);
        expect(document.querySelector('.palette-drag-ghost')).toBeNull();

        window.removeEventListener(PALETTE_DRAG_END, listener);
    });

    it('cancels a drag when the pointer is cancelled', () => {
        const container = mount();
        const item = container.querySelector<HTMLElement>('.palette-item__body')!;
        const events: PaletteDragDetail[] = [];
        const listener = (event: Event) => {
            events.push((event as CustomEvent<PaletteDragDetail>).detail);
        };
        window.addEventListener(PALETTE_DRAG_END, listener);

        item.dispatchEvent(
            new PointerEvent('pointerdown', {
                bubbles: true,
                button: 0,
                clientX: 10,
                clientY: 10,
                pointerId: 1,
            }),
        );
        window.dispatchEvent(
            new PointerEvent('pointermove', { clientX: 40, clientY: 30, pointerId: 1 }),
        );
        window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 }));

        expect(events).toHaveLength(1);
        expect(events[0].cancelled).toBe(true);
        expect(document.querySelector('.palette-drag-ghost')).toBeNull();

        window.removeEventListener(PALETTE_DRAG_END, listener);
    });

    it('falls back to mouse events when pointer input is unavailable', () => {
        const container = mount();
        const item = container.querySelector<HTMLElement>('.palette-item__body')!;
        const expected = object_type_registry.role_groups()[0].types[0];
        const events: PaletteDragDetail[] = [];
        const listener = (event: Event) => {
            events.push((event as CustomEvent<PaletteDragDetail>).detail);
        };
        window.addEventListener(PALETTE_DRAG_END, listener);

        item.dispatchEvent(
            new MouseEvent('mousedown', {
                bubbles: true,
                button: 0,
                clientX: 10,
                clientY: 10,
            }),
        );
        window.dispatchEvent(new MouseEvent('mousemove', { clientX: 40, clientY: 30 }));

        expect(document.querySelector('.palette-drag-ghost')).not.toBeNull();

        window.dispatchEvent(new MouseEvent('mouseup', { clientX: 240, clientY: 180 }));

        expect(events).toHaveLength(1);
        expect(events[0].type_id).toBe(expected.id);
        expect(events[0].client_x).toBe(240);
        expect(events[0].cancelled).toBe(false);

        window.removeEventListener(PALETTE_DRAG_END, listener);
    });

    it('treats the compatibility mousedown as part of a pointer drag', () => {
        const container = mount();
        const item = container.querySelector<HTMLElement>('.palette-item__body')!;
        const events: PaletteDragDetail[] = [];
        const listener = (event: Event) => {
            events.push((event as CustomEvent<PaletteDragDetail>).detail);
        };
        window.addEventListener(PALETTE_DRAG_END, listener);

        item.dispatchEvent(
            new PointerEvent('pointerdown', {
                bubbles: true,
                button: 0,
                clientX: 10,
                clientY: 10,
                pointerId: 1,
            }),
        );
        item.dispatchEvent(
            new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }),
        );

        expect(document.querySelector('.palette-drag-ghost')).toBeNull();

        window.dispatchEvent(
            new PointerEvent('pointermove', { clientX: 40, clientY: 30, pointerId: 1 }),
        );
        window.dispatchEvent(new MouseEvent('mousemove', { clientX: 40, clientY: 30 }));
        window.dispatchEvent(
            new PointerEvent('pointerup', { clientX: 240, clientY: 180, pointerId: 1 }),
        );
        window.dispatchEvent(new MouseEvent('mouseup', { clientX: 240, clientY: 180 }));

        expect(events).toHaveLength(1);
        expect(events[0].cancelled).toBe(false);
        expect(document.querySelector('.palette-drag-ghost')).toBeNull();

        window.removeEventListener(PALETTE_DRAG_END, listener);
    });

    it('receives the release even when the drop target stops propagation', () => {
        const container = mount();
        const item = container.querySelector<HTMLElement>('.palette-item__body')!;
        const events: PaletteDragDetail[] = [];
        const listener = (event: Event) => {
            events.push((event as CustomEvent<PaletteDragDetail>).detail);
        };
        window.addEventListener(PALETTE_DRAG_END, listener);

        const blocker = document.createElement('div');
        blocker.addEventListener('pointerup', (event) => event.stopPropagation());
        document.body.append(blocker);

        item.dispatchEvent(
            new PointerEvent('pointerdown', {
                bubbles: true,
                button: 0,
                clientX: 10,
                clientY: 10,
                pointerId: 1,
            }),
        );
        window.dispatchEvent(
            new PointerEvent('pointermove', { clientX: 40, clientY: 30, pointerId: 1 }),
        );
        blocker.dispatchEvent(
            new PointerEvent('pointerup', {
                bubbles: true,
                clientX: 240,
                clientY: 180,
                pointerId: 1,
            }),
        );

        expect(events).toHaveLength(1);
        expect(events[0].cancelled).toBe(false);

        window.removeEventListener(PALETTE_DRAG_END, listener);
    });

    it('suppresses the browser native drag so the pointer gesture stays in control', () => {
        const container = mount();
        const item = container.querySelector<HTMLElement>('.palette-item__body')!;
        const event = new Event('dragstart', { bubbles: true, cancelable: true });

        item.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
    });

    it('does not render built-in endpoint types', () => {
        const container = mount();
        const labels = [...container.querySelectorAll('.palette-item__text')].map(
            (element) => element.textContent,
        );

        expect(labels).not.toContain('Source');
        expect(labels).not.toContain('Sink');
    });

    it('folds and unfolds the object library', () => {
        const container = mount();
        const toggle = container.querySelector<HTMLButtonElement>('.palette__fold')!;

        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(toggle.getAttribute('aria-label')).toBe('Collapse object library');
        expect(container.querySelector('.palette-tree')).not.toBeNull();

        toggle.click();
        flush();

        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(toggle.getAttribute('aria-label')).toBe('Expand object library');
        expect(container.querySelector('.palette-tree')).toBeNull();
        expect(container.querySelector('.palette__footer')).toBeNull();
        expect(container.querySelector('.palette__count')).not.toBeNull();

        toggle.click();
        flush();

        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(container.querySelector('.palette-tree')).not.toBeNull();
        expect(container.querySelector('.palette__footer')).not.toBeNull();
    });

    it('follows the active schema when a new document is loaded', () => {
        const schema = create_schema_controller();
        const container = mount(schema);

        expect(container.querySelectorAll('.palette-item').length).toBe(
            object_type_registry.palette_types().length,
        );

        schema.load_pal_example();
        flush();

        expect(container.textContent).toContain('PAL search schema');
        expect(container.querySelector('.palette__count')?.textContent).toBe('29');
        expect(container.textContent).toContain('Input Stream');
        expect(container.textContent).toContain('Search Orchestrator');
        expect(container.textContent).not.toContain('HTTP Source');
    });

    it('marks compatible types around the selected object', () => {
        const schema = create_schema_controller();
        schema.load_pal_example();
        flush();
        const controller = create_pipeline_controller(schema.registry);
        controller.add_node('fft', { x: 0, y: 0 });
        flush();

        const container = mount(schema, controller);
        const body_for = (label: string) =>
            [...container.querySelectorAll<HTMLElement>('.palette-item__body')].find(
                (body) => body.querySelector('.palette-item__text')?.textContent === label,
            )!;

        const input_stream = body_for('Input Stream');
        expect(input_stream.dataset.affinity).toBe('unavailable');
        expect(input_stream.classList.contains('palette-item__body--unavailable')).toBe(true);
        expect(input_stream.title).toContain('Cannot connect to the selected object.');

        const dedispersion = body_for('Dedispersion');
        expect(dedispersion.dataset.affinity).toBe('input');
        expect(dedispersion.classList.contains('palette-item__body--input')).toBe(true);

        const deredden = body_for('Deredden');
        expect(deredden.dataset.affinity).toBe('output');
        expect(deredden.classList.contains('palette-item__body--output')).toBe(true);

        const resampler = body_for('Resampler');
        expect(resampler.dataset.affinity).toBe('both');
        expect(resampler.classList.contains('palette-item__body--both')).toBe(true);

        expect(container.querySelector('.palette__footer--legend')?.textContent).toContain(
            'Feeds selection',
        );
        expect(container.querySelector('.palette__footer--legend')?.textContent).toContain(
            'Selection feeds',
        );
    });

    it('clears the compatibility preview when selection is cleared', () => {
        const schema = create_schema_controller();
        schema.load_pal_example();
        flush();
        const controller = create_pipeline_controller(schema.registry);
        controller.add_node('fft', { x: 0, y: 0 });
        flush();

        const container = mount(schema, controller);
        expect(container.querySelectorAll('[data-affinity]').length).toBeGreaterThan(0);
        expect(container.querySelector('.palette__footer--legend')).not.toBeNull();

        controller.select_node(null);
        flush();

        expect(container.querySelectorAll('[data-affinity]')).toHaveLength(0);
        expect(container.querySelector('.palette__footer--legend')).toBeNull();
        expect(container.textContent).toContain(
            'Links snap to the nearest object with a free slot',
        );
    });
});
