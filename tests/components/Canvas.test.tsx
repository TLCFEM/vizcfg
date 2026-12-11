import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import Canvas from '../../src/components/Canvas';
import { create_connection_tool } from '../../src/domain/connection-tool';
import { create_pipeline_controller } from '../../src/domain/pipeline';
import { THEME_STORAGE_KEY, create_canvas_settings } from '../../src/domain/settings';
import {
    PALETTE_DRAG_END,
    PALETTE_DRAG_MOVE,
    PALETTE_DRAG_START,
    type PaletteDragDetail,
} from '../../src/components/drag-drop';

const disposers: Array<() => void> = [];

function rect(left: number, top: number, right: number, bottom: number): DOMRect {
    return {
        left,
        top,
        right,
        bottom,
        width: right - left,
        height: bottom - top,
        x: left,
        y: top,
        toJSON: () => ({}),
    } as DOMRect;
}

function mount() {
    const controller = create_pipeline_controller();
    const tool = create_connection_tool(controller);
    const settings = create_canvas_settings();
    const container = document.createElement('div');
    document.body.append(container);

    disposers.push(
        render(() => <Canvas controller={controller} tool={tool} settings={settings} />, container),
    );
    flush();

    const surface = container.querySelector<HTMLElement>('.canvas-surface')!;
    surface.getBoundingClientRect = () => rect(0, 0, 800, 600);

    return { container, controller, tool, settings, surface };
}

function drag(container: HTMLElement, type: string, client_x: number, client_y: number): void {
    const detail: PaletteDragDetail = {
        type_id: 'map',
        label: 'Map',
        icon: '⤳',
        color: '#38bdf8',
        slots: '1→1',
        multi: false,
        client_x,
        client_y,
        cancelled: false,
    };

    window.dispatchEvent(new CustomEvent(type, { detail }));
    flush();

    if (type === PALETTE_DRAG_START) {
        const zone = container.querySelector<HTMLElement>('.canvas-cancel-zone');
        if (zone) {
            zone.getBoundingClientRect = () => rect(18, 470, 240, 590);
        }
    }
}

afterEach(() => {
    for (const dispose of disposers.splice(0)) {
        dispose();
    }
    localStorage.removeItem(THEME_STORAGE_KEY);
    document.body.innerHTML = '';
});

describe('Canvas palette drag', () => {
    it('shows a cancel zone and discards the object dropped on it', () => {
        const { container, controller } = mount();

        expect(container.querySelector('.canvas-cancel-zone')).toBeNull();

        drag(container, PALETTE_DRAG_START, 200, 200);
        const zone = container.querySelector<HTMLElement>('.canvas-cancel-zone');
        expect(zone).not.toBeNull();

        drag(container, PALETTE_DRAG_MOVE, 100, 540);
        expect(zone?.classList.contains('is-active')).toBe(true);

        drag(container, PALETTE_DRAG_END, 100, 540);

        expect(controller.nodes()).toHaveLength(0);
        expect(container.querySelector('.canvas-cancel-zone')).toBeNull();
    });

    it('ignores drag movement events without a detail payload', () => {
        const { container } = mount();

        window.dispatchEvent(new CustomEvent(PALETTE_DRAG_MOVE));
        flush();

        expect(container.querySelector('.canvas-drop-overlay')).toBeNull();
        expect(container.querySelector('.canvas-cancel-zone')).toBeNull();
    });

    it('adds the object when released on the canvas away from the cancel zone', () => {
        const { container, controller } = mount();

        drag(container, PALETTE_DRAG_START, 400, 300);
        drag(container, PALETTE_DRAG_MOVE, 420, 320);
        drag(container, PALETTE_DRAG_END, 420, 320);

        expect(controller.nodes()).toHaveLength(1);
        expect(container.querySelector('.canvas-cancel-zone')).toBeNull();
    });
});

describe('Canvas link clicks', () => {
    function link() {
        const controller = create_pipeline_controller();
        const tool = create_connection_tool(controller);
        const settings = create_canvas_settings();
        const container = document.createElement('div');
        document.body.append(container);

        disposers.push(
            render(
                () => <Canvas controller={controller} tool={tool} settings={settings} />,
                container,
            ),
        );
        flush();

        const from = controller.add_node('map', { x: 0, y: 0 })!;
        flush();
        const to = controller.add_node('map', { x: 400, y: 0 })!;
        flush();
        controller.add_link(from.id, to.id);
        flush();

        return { container, controller, tool };
    }

    it('selects a link when its visible stroke is clicked in arrange mode', () => {
        const { container, controller, tool } = link();
        const stroke = container.querySelector<SVGPathElement>('.canvas-link')!;

        stroke.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        flush();

        expect(controller.edges()).toHaveLength(1);
        expect(tool.selected_link()?.id).toBe(controller.edges()[0].id);
    });

    it('removes a link when its visible stroke is clicked in unlink mode', () => {
        const { container, controller, tool } = link();
        tool.set_mode('unlink');
        flush();

        container
            .querySelector<SVGPathElement>('.canvas-link')!
            .dispatchEvent(new MouseEvent('click', { bubbles: true }));
        flush();

        expect(controller.edges()).toHaveLength(0);
        expect(tool.status().title).toBe('Link removed');
    });
});

describe('Canvas link rendering', () => {
    it('paints every link with a resolvable paint server and arrow marker', () => {
        const { container, controller } = mount();
        controller.add_node('http-source', { x: 100, y: 100 });
        flush();
        const sink = controller.add_node('console-sink', { x: 400, y: 200 })!;
        flush();

        expect(controller.edges()).toHaveLength(1);

        const painted = container.querySelector<SVGPathElement>('.canvas-link')!;
        const gradient = container.querySelector<SVGLinearGradientElement>('linearGradient')!;
        const marker = container.querySelector<SVGMarkerElement>('marker')!;

        // The stroke/marker attributes must reference the actual DOM ids.
        // Percent-encoded ids do not match their encoded attribute value, so
        // links silently lose their paint.
        expect(gradient.id).not.toContain('%');
        expect(marker.id).not.toContain('%');
        expect(painted.getAttribute('stroke')).toBe(`url(#${gradient.id})`);
        expect(painted.getAttribute('marker-end')).toBe(`url(#${marker.id})`);
        expect(controller.edges()[0].to).toBe(sink.id);
    });

    it('gives each link its own paint ids when links are added and removed', () => {
        const { container, controller } = mount();
        const first = controller.add_node('map', { x: 100, y: 100 })!;
        flush();
        const second = controller.add_node('map', { x: 400, y: 100 })!;
        flush();
        controller.add_node('map', { x: 700, y: 100 });
        flush();

        expect(controller.edges()).toHaveLength(2);

        const gradient_ids = [...container.querySelectorAll('linearGradient')].map(
            (gradient) => gradient.id,
        );
        const marker_ids = [...container.querySelectorAll('marker')].map((marker) => marker.id);
        expect(new Set(gradient_ids).size).toBe(gradient_ids.length);
        expect(new Set(marker_ids).size).toBe(marker_ids.length);

        controller.remove_link(`${first.id}->${second.id}`);
        flush();

        expect(container.querySelectorAll('.canvas-link')).toHaveLength(1);
        expect(container.querySelectorAll('linearGradient')).toHaveLength(1);
        expect(container.querySelectorAll('marker')).toHaveLength(1);
    });

    it('keeps rendered links in sync when auto-linking and deleting', () => {
        const { container, controller } = mount();
        const left = controller.add_node('map', { x: 0, y: 0 })!;
        flush();
        const right = controller.add_node('map', { x: 1200, y: 0 })!;
        flush();
        controller.add_link(left.id, right.id);
        flush();

        const rendered = () => container.querySelectorAll('.canvas-link').length;
        expect(rendered()).toBe(1);

        const middle = controller.add_node('map', { x: 600, y: 0 })!;
        flush();

        expect(controller.edges().map((edge) => edge.id)).toEqual([
            `${left.id}->${middle.id}`,
            `${middle.id}->${right.id}`,
        ]);
        expect(rendered()).toBe(2);

        controller.delete_node(middle.id);
        flush();

        expect(controller.edges().map((edge) => edge.id)).toEqual([`${left.id}->${right.id}`]);
        expect(rendered()).toBe(1);
    });

    it('removes a rendered link as soon as it is unlinked', () => {
        const { container, controller } = mount();
        const left = controller.add_node('map', { x: 0, y: 0 })!;
        flush();
        const right = controller.add_node('map', { x: 1200, y: 0 })!;
        flush();
        controller.add_link(left.id, right.id);
        flush();

        expect(container.querySelectorAll('.canvas-link')).toHaveLength(1);

        controller.remove_link(`${left.id}->${right.id}`);
        flush();

        expect(container.querySelectorAll('.canvas-link')).toHaveLength(0);
    });
});

function viewport_scale(container: HTMLElement): number {
    const transform = container.querySelector<HTMLElement>('.canvas-viewport')!.style.transform;
    return Number(/scale\(([\d.]+)\)/.exec(transform)?.[1] ?? 'NaN');
}

function viewport_translate(container: HTMLElement): { x: number; y: number } {
    const transform = container.querySelector<HTMLElement>('.canvas-viewport')!.style.transform;
    const match = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(transform);
    return { x: Number(match?.[1] ?? 'NaN'), y: Number(match?.[2] ?? 'NaN') };
}

describe('Canvas zoom and pan', () => {
    it('zooms in and out around the pointer with the wheel', () => {
        const { container, surface } = mount();
        const wheel = (delta_y: number, client_x = 400, client_y = 300) => {
            const event = new WheelEvent('wheel', {
                bubbles: true,
                cancelable: true,
                deltaY: delta_y,
                clientX: client_x,
                clientY: client_y,
            });
            surface.dispatchEvent(event);
            flush();
            return event;
        };

        expect(viewport_scale(container)).toBe(1);

        const zoom_in = wheel(-200);
        expect(zoom_in.defaultPrevented).toBe(true);
        expect(viewport_scale(container)).toBeGreaterThan(1);

        const zoomed = viewport_scale(container);
        wheel(200);
        expect(viewport_scale(container)).toBeLessThan(zoomed);
    });

    it('removes the wheel listener when the canvas is disposed', () => {
        const { surface } = mount();
        const remove_listener = vi.spyOn(surface, 'removeEventListener');

        disposers.pop()!();

        expect(remove_listener).toHaveBeenCalledWith('wheel', expect.any(Function));
    });

    it('clamps the scale to the supported range', () => {
        const { container, surface } = mount();

        for (let index = 0; index < 30; index += 1) {
            surface.dispatchEvent(
                new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -500 }),
            );
            flush();
        }
        expect(viewport_scale(container)).toBe(2.4);

        for (let index = 0; index < 60; index += 1) {
            surface.dispatchEvent(
                new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 500 }),
            );
            flush();
        }
        expect(viewport_scale(container)).toBe(0.4);
    });

    it('pans the canvas by dragging the background', () => {
        const { container, surface } = mount();

        surface.dispatchEvent(
            new PointerEvent('pointerdown', {
                bubbles: true,
                button: 0,
                clientX: 100,
                clientY: 100,
                pointerId: 1,
            }),
        );
        surface.dispatchEvent(
            new PointerEvent('pointermove', {
                bubbles: true,
                clientX: 160,
                clientY: 140,
                pointerId: 1,
            }),
        );
        flush();

        expect(viewport_translate(container)).toEqual({ x: 60, y: 40 });
        expect(surface.classList.contains('is-panning')).toBe(true);

        surface.dispatchEvent(
            new PointerEvent('pointerup', {
                bubbles: true,
                clientX: 160,
                clientY: 140,
                pointerId: 1,
            }),
        );
        flush();

        expect(surface.classList.contains('is-panning')).toBe(false);
    });

    it('ignores tiny pointer jitter before starting a pan', () => {
        const { container, surface } = mount();

        surface.dispatchEvent(
            new PointerEvent('pointerdown', {
                bubbles: true,
                button: 0,
                clientX: 100,
                clientY: 100,
                pointerId: 1,
            }),
        );
        surface.dispatchEvent(
            new PointerEvent('pointermove', {
                bubbles: true,
                clientX: 102,
                clientY: 101,
                pointerId: 1,
            }),
        );
        flush();

        expect(viewport_translate(container)).toEqual({ x: 0, y: 0 });
    });

    it('ignores pointer moves and releases without an active pan', () => {
        const { container, surface } = mount();

        surface.dispatchEvent(
            new PointerEvent('pointermove', { bubbles: true, clientX: 50, clientY: 50 }),
        );
        surface.dispatchEvent(
            new PointerEvent('pointerup', { bubbles: true, clientX: 50, clientY: 50 }),
        );
        flush();

        expect(viewport_translate(container)).toEqual({ x: 0, y: 0 });
    });

    it('does not pan from a secondary button or from an object card', () => {
        const { container, controller, surface } = mount();
        controller.add_node('map', { x: 100, y: 100 });
        flush();

        surface.dispatchEvent(
            new PointerEvent('pointerdown', {
                bubbles: true,
                button: 2,
                clientX: 100,
                clientY: 100,
                pointerId: 1,
            }),
        );
        surface.querySelector('.node-card')!.dispatchEvent(
            new PointerEvent('pointerdown', {
                bubbles: true,
                button: 0,
                clientX: 100,
                clientY: 100,
                pointerId: 2,
            }),
        );
        surface.dispatchEvent(
            new PointerEvent('pointermove', {
                bubbles: true,
                clientX: 150,
                clientY: 150,
                pointerId: 1,
            }),
        );
        flush();

        expect(viewport_translate(container)).toEqual({ x: 0, y: 0 });
    });

    it('suppresses the click that follows a pan', () => {
        const { controller, surface } = mount();
        const node = controller.add_node('map', { x: 100, y: 100 })!;
        flush();
        expect(controller.selected_id()).toBe(node.id);

        surface.dispatchEvent(
            new PointerEvent('pointerdown', {
                bubbles: true,
                button: 0,
                clientX: 100,
                clientY: 100,
                pointerId: 1,
            }),
        );
        surface.dispatchEvent(
            new PointerEvent('pointermove', {
                bubbles: true,
                clientX: 160,
                clientY: 140,
                pointerId: 1,
            }),
        );
        surface.dispatchEvent(
            new PointerEvent('pointerup', {
                bubbles: true,
                clientX: 160,
                clientY: 140,
                pointerId: 1,
            }),
        );
        surface.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        flush();

        expect(controller.selected_id()).toBe(node.id);

        surface.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        flush();

        expect(controller.selected_id()).toBeNull();
    });
});

describe('Canvas HTML5 drag and drop', () => {
    function drag_event(
        type: string,
        options: { client_x?: number; client_y?: number; data?: Map<string, string> } = {},
    ): Event {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.assign(event, {
            clientX: options.client_x ?? 0,
            clientY: options.client_y ?? 0,
            dataTransfer: {
                dropEffect: 'none',
                getData: (mime: string) => options.data?.get(mime) ?? '',
                setData: () => {},
            },
        });
        return event;
    }

    it('shows the drop overlay while dragging over the canvas', () => {
        const { container, surface } = mount();

        surface.dispatchEvent(drag_event('dragover'));
        flush();

        expect(container.querySelector('.canvas-drop-overlay')).not.toBeNull();
        expect(surface.classList.contains('is-drop-target')).toBe(true);
    });

    it('hides the overlay when the drag leaves the surface', () => {
        const { container, surface } = mount();

        surface.dispatchEvent(drag_event('dragover'));
        flush();
        surface.dispatchEvent(drag_event('dragleave'));
        flush();

        expect(container.querySelector('.canvas-drop-overlay')).toBeNull();
        expect(surface.classList.contains('is-drop-target')).toBe(false);
    });

    it('adds an object dropped with the custom MIME type', () => {
        const { container, controller, surface } = mount();
        const data = new Map([['application/x-pipeline-object-type', 'map']]);

        surface.dispatchEvent(drag_event('drop', { client_x: 400, client_y: 300, data }));
        flush();

        expect(controller.nodes()).toHaveLength(1);
        expect(controller.nodes()[0].object_type.id).toBe('map');
        expect(container.querySelector('.canvas-drop-overlay')).toBeNull();
    });

    it('ignores a drop without usable drag data', () => {
        const { controller, surface } = mount();

        surface.dispatchEvent(drag_event('drop', { client_x: 400, client_y: 300 }));
        flush();

        expect(controller.nodes()).toHaveLength(0);
    });

    it('ignores a drop event without a data transfer', () => {
        const { controller, surface } = mount();

        surface.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
        flush();

        expect(controller.nodes()).toHaveLength(0);
    });
});

describe('Canvas link selection', () => {
    it('shows a delete button for the selected link and removes it', () => {
        const { container, controller, tool } = mount();
        const left = controller.add_node('map', { x: 0, y: 0 })!;
        flush();
        const right = controller.add_node('map', { x: 1200, y: 0 })!;
        flush();
        controller.add_link(left.id, right.id);
        flush();

        tool.handle_edge_click(controller.edges()[0].id);
        flush();

        const delete_button = container.querySelector<HTMLButtonElement>('.link-delete');
        expect(delete_button).not.toBeNull();
        expect(delete_button?.getAttribute('aria-label')).toBe('Delete link');

        delete_button!.click();
        flush();

        expect(controller.edges()).toHaveLength(0);
        expect(container.querySelector('.link-delete')).toBeNull();
    });
});

describe('Canvas snapping', () => {
    it('snaps moved objects to the grid when snapping is enabled', () => {
        const { container, controller, settings } = mount();
        settings.set_snap_to_grid(true);
        flush();
        const node = controller.add_node('map', { x: 100, y: 100 })!;
        flush();

        const header = container.querySelector<HTMLElement>('.node-card__header')!;
        header.dispatchEvent(
            new PointerEvent('pointerdown', {
                bubbles: true,
                button: 0,
                clientX: 0,
                clientY: 0,
                pointerId: 1,
            }),
        );
        header.dispatchEvent(
            new PointerEvent('pointermove', {
                bubbles: true,
                clientX: 37,
                clientY: 50,
                pointerId: 1,
            }),
        );
        flush();

        const moved = controller.node_by_id(node.id)!;
        expect(moved.position.x % 24).toBe(0);
        expect(moved.position.y % 24).toBe(0);
    });
});
