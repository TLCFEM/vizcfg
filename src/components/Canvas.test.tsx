import { afterEach, describe, expect, it } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import Canvas from './Canvas';
import { create_connection_tool } from '../domain/connection-tool';
import { create_pipeline_controller } from '../domain/pipeline';
import { THEME_STORAGE_KEY, create_canvas_settings } from '../domain/settings';
import {
    PALETTE_DRAG_END,
    PALETTE_DRAG_MOVE,
    PALETTE_DRAG_START,
    type PaletteDragDetail,
} from './drag-drop';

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

    return { container, controller, tool };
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
        const sink = controller.add_node('console-sink', { x: 2200, y: 900 })!;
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
