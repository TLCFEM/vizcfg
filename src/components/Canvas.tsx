import { For, Show, createMemo, createSignal, createUniqueId, onSettled } from 'solid-js';
import type { PipelineController } from '../domain/pipeline';
import type { ConnectionTool } from '../domain/connection-tool';
import {
    edge_midpoint,
    edge_path,
    node_obstacle,
    resolve_edge_ports,
    type LinkRouting,
    type Point,
} from '../domain/graph';
import { GRID_SIZE, snap_center, snap_position, type CanvasSettings } from '../domain/settings';
import NodeCard from './NodeCard';
import {
    PALETTE_DRAG_END,
    PALETTE_DRAG_MOVE,
    PALETTE_DRAG_START,
    read_node_drag_data,
    type PaletteDragDetail,
} from './drag-drop';

interface CanvasProps {
    controller: PipelineController;
    tool: ConnectionTool;
    settings: CanvasSettings;
}

const MIN_SCALE = 0.4;
const MAX_SCALE = 2.4;
const WHEEL_ZOOM_SENSITIVITY = 0.0015;
const PAN_THRESHOLD = 3;
const LINK_FALLBACK_COLOR = '#53627d';
const LINK_INVALID_COLOR = '#fb7185';

interface PanState {
    pointer_id: number;
    start_x: number;
    start_y: number;
    origin_x: number;
    origin_y: number;
}

export default function Canvas(props: CanvasProps) {
    let surface_ref: HTMLDivElement | undefined;
    let cancel_zone_ref: HTMLDivElement | undefined;
    const [drop_active, set_drop_active] = createSignal(false);
    const [drag_active, set_drag_active] = createSignal(false);
    const [cancel_hover, set_cancel_hover] = createSignal(false);
    const [scale, set_scale] = createSignal(1);
    const [pan, set_pan] = createSignal<Point>({ x: 0, y: 0 });
    const [panning, set_panning] = createSignal(false);
    let pan_state: PanState | null = null;
    let pan_moved = false;
    let suppress_click = false;

    const edge_ports = createMemo(() =>
        resolve_edge_ports(props.controller.edges(), props.controller.nodes()),
    );

    const edge_obstacles = createMemo(() => props.controller.nodes().map(node_obstacle));

    const node_colors = createMemo(
        () =>
            new Map(
                props.controller.nodes().map((node) => [node.id, node.object_type.color] as const),
            ),
    );

    const node_color = (id: string): string => node_colors().get(id) ?? LINK_FALLBACK_COLOR;

    const link_routing = (): LinkRouting =>
        props.settings.orthogonal_links() ? 'orthogonal' : 'curved';

    function move_node(id: string, position: Point): void {
        props.controller.move_node(id, snap_position(position, props.settings.snap_to_grid()));
    }

    const selected_link_ports = createMemo(() => {
        const link = props.tool.selected_link();
        return link ? edge_ports().get(link.id) : undefined;
    });

    function to_content_point(client_x: number, client_y: number): Point {
        const rect = surface_ref?.getBoundingClientRect();
        const current_scale = scale();
        const current_pan = pan();

        return {
            x: (client_x - (rect?.left ?? 0) - current_pan.x) / current_scale,
            y: (client_y - (rect?.top ?? 0) - current_pan.y) / current_scale,
        };
    }

    function is_background_target(target: EventTarget | null): boolean {
        const element = target as HTMLElement | null;
        if (!element || !surface_ref) {
            return false;
        }

        return element === surface_ref || element.classList.contains('canvas-viewport');
    }

    function handle_wheel(event: WheelEvent): void {
        if (!surface_ref) {
            return;
        }

        event.preventDefault();

        const rect = surface_ref.getBoundingClientRect();
        const current_scale = scale();
        const current_pan = pan();
        const next_scale = Math.min(
            MAX_SCALE,
            Math.max(MIN_SCALE, current_scale * Math.exp(-event.deltaY * WHEEL_ZOOM_SENSITIVITY)),
        );

        if (next_scale === current_scale) {
            return;
        }

        // Keep the content point under the cursor anchored while zooming.
        const pointer_x = event.clientX - rect.left;
        const pointer_y = event.clientY - rect.top;
        const content_x = (pointer_x - current_pan.x) / current_scale;
        const content_y = (pointer_y - current_pan.y) / current_scale;

        set_scale(next_scale);
        set_pan({
            x: pointer_x - content_x * next_scale,
            y: pointer_y - content_y * next_scale,
        });
    }

    function handle_pointer_down(event: PointerEvent): void {
        if (event.button !== 0 || !is_background_target(event.target)) {
            return;
        }

        pan_state = {
            pointer_id: event.pointerId,
            start_x: event.clientX,
            start_y: event.clientY,
            origin_x: pan().x,
            origin_y: pan().y,
        };
        pan_moved = false;
        suppress_click = false;
        set_panning(true);
        surface_ref?.setPointerCapture(event.pointerId);
    }

    function handle_pointer_move(event: PointerEvent): void {
        if (!pan_state || event.pointerId !== pan_state.pointer_id) {
            return;
        }

        const delta_x = event.clientX - pan_state.start_x;
        const delta_y = event.clientY - pan_state.start_y;

        if (!pan_moved) {
            if (Math.hypot(delta_x, delta_y) <= PAN_THRESHOLD) {
                return;
            }
            pan_moved = true;
        }

        set_pan({
            x: pan_state.origin_x + delta_x,
            y: pan_state.origin_y + delta_y,
        });
    }

    function handle_pointer_up(event: PointerEvent): void {
        if (!pan_state || event.pointerId !== pan_state.pointer_id) {
            return;
        }

        if (surface_ref?.hasPointerCapture(event.pointerId)) {
            surface_ref.releasePointerCapture(event.pointerId);
        }
        suppress_click = pan_moved;
        pan_state = null;
        set_panning(false);
    }

    onSettled(() => {
        // Capture the element: refs are cleared during disposal, and the
        // cleanup still has to remove the listener from the same node.
        const surface = surface_ref;
        if (!surface) {
            return;
        }

        // The wheel listener must be non-passive so the canvas can own zooming.
        surface.addEventListener('wheel', handle_wheel, { passive: false });
        window.addEventListener(PALETTE_DRAG_START, handle_palette_drag_move);
        window.addEventListener(PALETTE_DRAG_MOVE, handle_palette_drag_move);
        window.addEventListener(PALETTE_DRAG_END, handle_palette_drag_end);

        return () => {
            surface.removeEventListener('wheel', handle_wheel);
            window.removeEventListener(PALETTE_DRAG_START, handle_palette_drag_move);
            window.removeEventListener(PALETTE_DRAG_MOVE, handle_palette_drag_move);
            window.removeEventListener(PALETTE_DRAG_END, handle_palette_drag_end);
        };
    });

    function pointer_inside_surface(client_x: number, client_y: number): boolean {
        return pointer_inside_element(surface_ref, client_x, client_y);
    }

    function pointer_inside_element(
        element: HTMLElement | undefined,
        client_x: number,
        client_y: number,
    ): boolean {
        const rect = element?.getBoundingClientRect();
        if (!rect) {
            return false;
        }

        return (
            client_x >= rect.left &&
            client_x <= rect.right &&
            client_y >= rect.top &&
            client_y <= rect.bottom
        );
    }

    function handle_palette_drag_move(event: Event): void {
        const detail = (event as CustomEvent<PaletteDragDetail>).detail;
        if (!detail) {
            return;
        }

        const over_cancel = pointer_inside_element(
            cancel_zone_ref,
            detail.client_x,
            detail.client_y,
        );

        set_drag_active(true);
        set_cancel_hover(over_cancel);
        set_drop_active(!over_cancel && pointer_inside_surface(detail.client_x, detail.client_y));
    }

    function handle_palette_drag_end(event: Event): void {
        const detail = (event as CustomEvent<PaletteDragDetail>).detail;
        const over_cancel = detail
            ? pointer_inside_element(cancel_zone_ref, detail.client_x, detail.client_y)
            : false;

        set_drag_active(false);
        set_cancel_hover(false);
        set_drop_active(false);

        if (
            !detail ||
            detail.cancelled ||
            over_cancel ||
            !pointer_inside_surface(detail.client_x, detail.client_y)
        ) {
            return;
        }

        props.tool.cancel();
        props.controller.add_node(
            detail.type_id,
            snap_center(
                to_content_point(detail.client_x, detail.client_y),
                props.settings.snap_to_grid(),
            ),
        );
    }

    function handle_drag_over(event: DragEvent): void {
        event.preventDefault();
        if (event.dataTransfer) {
            event.dataTransfer.dropEffect = 'copy';
        }
        set_drop_active(true);
    }

    function handle_drag_leave(event: DragEvent): void {
        if (event.target === event.currentTarget) {
            set_drop_active(false);
        }
    }

    function handle_drop(event: DragEvent): void {
        event.preventDefault();
        set_drop_active(false);

        if (!surface_ref || !event.dataTransfer) {
            return;
        }

        const type_id = read_node_drag_data(event.dataTransfer);
        if (!type_id) {
            return;
        }

        props.tool.cancel();

        props.controller.add_node(
            type_id,
            snap_center(
                to_content_point(event.clientX, event.clientY),
                props.settings.snap_to_grid(),
            ),
        );
    }

    function handle_background_click(event: MouseEvent): void {
        // A click always follows a pan gesture. Consume the flag on every click,
        // even when the click landed on a card, so the next background click is
        // not swallowed as well.
        const followed_pan = suppress_click;
        suppress_click = false;

        if (!is_background_target(event.target) || followed_pan) {
            return;
        }

        props.tool.handle_background_click();
    }

    return (
        <div
            ref={surface_ref}
            class={[
                'canvas-surface',
                {
                    'is-drop-target': drop_active(),
                    'is-linking': props.tool.mode() === 'link',
                    'is-unlinking': props.tool.mode() === 'unlink',
                    'is-panning': panning(),
                },
            ]}
            style={{
                'background-size': `${GRID_SIZE * scale()}px ${GRID_SIZE * scale()}px, 100% 100%`,
                'background-position': `${pan().x}px ${pan().y}px, center`,
            }}
            onDragOver={handle_drag_over}
            onDragLeave={handle_drag_leave}
            onDrop={handle_drop}
            onPointerDown={handle_pointer_down}
            onPointerMove={handle_pointer_move}
            onPointerUp={handle_pointer_up}
            onPointerCancel={handle_pointer_up}
            onClick={handle_background_click}
        >
            <div
                class="canvas-viewport"
                style={{
                    transform: `translate(${pan().x}px, ${pan().y}px) scale(${scale()})`,
                }}
            >
                <svg
                    class={[
                        'canvas-links',
                        {
                            'is-unlinking': props.tool.mode() === 'unlink',
                            'is-selecting': props.tool.mode() === 'select',
                            'is-flowing': props.settings.animate_flow(),
                        },
                    ]}
                    aria-hidden="true"
                >
                    <For each={props.controller.edges()} keyed={(edge) => edge.id}>
                        {(edge) => {
                            const current = () => edge();
                            const dom_id = createUniqueId();
                            const gradient_id = () => `link-gradient-${dom_id}`;
                            const marker_id = () => `link-arrow-${dom_id}`;
                            const selected = () => props.tool.selected_link()?.id === current().id;
                            const invalid = () =>
                                props.controller.invalid_edge_ids().has(current().id);

                            return (
                                <Show when={edge_ports().get(current().id)}>
                                    {(ports) => {
                                        // A zero-length gradient axis would paint only one stop.
                                        const end = () => {
                                            const point = ports();
                                            return point.to.x === point.from.x &&
                                                point.to.y === point.from.y
                                                ? { x: point.from.x + 1, y: point.from.y }
                                                : point.to;
                                        };
                                        const path = () =>
                                            edge_path(
                                                ports().from,
                                                ports().to,
                                                link_routing(),
                                                edge_obstacles(),
                                            );

                                        return (
                                            <g
                                                onClick={() =>
                                                    props.tool.handle_edge_click(current().id)
                                                }
                                            >
                                                <linearGradient
                                                    id={gradient_id()}
                                                    gradientUnits="userSpaceOnUse"
                                                    x1={ports().from.x}
                                                    y1={ports().from.y}
                                                    x2={end().x}
                                                    y2={end().y}
                                                >
                                                    <stop
                                                        offset="0%"
                                                        stop-color={node_color(current().from)}
                                                    />
                                                    <stop
                                                        offset="100%"
                                                        stop-color={node_color(current().to)}
                                                    />
                                                </linearGradient>
                                                <marker
                                                    id={marker_id()}
                                                    markerWidth="8"
                                                    markerHeight="8"
                                                    refX="8"
                                                    refY="4"
                                                    orient="auto"
                                                >
                                                    <path
                                                        d="M 0 0 L 8 4 L 0 8 z"
                                                        fill={
                                                            invalid()
                                                                ? LINK_INVALID_COLOR
                                                                : node_color(current().to)
                                                        }
                                                    />
                                                </marker>
                                                <path class="canvas-link__hit" d={path()} />
                                                <path
                                                    class={[
                                                        'canvas-link',
                                                        {
                                                            'is-selected': selected(),
                                                            'is-invalid': invalid(),
                                                        },
                                                    ]}
                                                    d={path()}
                                                    stroke={`url(#${gradient_id()})`}
                                                    marker-end={`url(#${marker_id()})`}
                                                />
                                                <path
                                                    class={[
                                                        'canvas-link__flow',
                                                        { 'is-invalid': invalid() },
                                                    ]}
                                                    d={path()}
                                                />
                                            </g>
                                        );
                                    }}
                                </Show>
                            );
                        }}
                    </For>
                </svg>

                <Show when={selected_link_ports()}>
                    {(ports) => {
                        const midpoint = () =>
                            edge_midpoint(
                                ports().from,
                                ports().to,
                                link_routing(),
                                edge_obstacles(),
                            );

                        return (
                            <button
                                type="button"
                                class="link-delete"
                                title="Delete link"
                                aria-label="Delete link"
                                style={{
                                    left: `${midpoint().x}px`,
                                    top: `${midpoint().y}px`,
                                    transform: `translate(-50%, -50%) scale(${1 / scale()})`,
                                }}
                                onPointerDown={(event) => event.stopPropagation()}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    props.tool.delete_selected_link();
                                }}
                            >
                                ×
                            </button>
                        );
                    }}
                </Show>

                <For each={props.controller.nodes()} keyed={false}>
                    {(node) => (
                        <NodeCard
                            node={node}
                            to_content_point={to_content_point}
                            input_links={props.controller.link_counts().get(node().id)?.input ?? 0}
                            output_links={
                                props.controller.link_counts().get(node().id)?.output ?? 0
                            }
                            issues={props.controller.node_issues(node().id)}
                            selected={props.controller.selected_id() === node().id}
                            drag_enabled={props.tool.mode() === 'select'}
                            link_source={props.tool.is_pending(node().id)}
                            can_delete={props.tool.mode() === 'select'}
                            on_select={props.tool.handle_node_click}
                            on_move={move_node}
                            on_delete={props.controller.delete_node}
                        />
                    )}
                </For>
            </div>

            <Show when={props.controller.stats().nodes === 0}>
                <div class="canvas-hint">
                    <span class="canvas-hint__icon">＋</span>
                    <strong>Drag an object from the library</strong>
                    <span class="canvas-hint__copy">
                        Start with a blank canvas and build your pipeline from the first object.
                    </span>
                    <span class="canvas-hint__gestures">
                        Scroll to zoom · Drag the background to pan
                    </span>
                </div>
            </Show>

            <Show when={drop_active()}>
                <div class="canvas-drop-overlay">
                    <span>Release to place object</span>
                </div>
            </Show>

            <Show when={drag_active()}>
                <div
                    ref={cancel_zone_ref}
                    class={['canvas-cancel-zone', { 'is-active': cancel_hover() }]}
                    aria-hidden="true"
                >
                    <span class="canvas-cancel-zone__icon">×</span>
                    <span class="canvas-cancel-zone__copy">
                        <strong>
                            {cancel_hover() ? 'Release to cancel' : 'Drop here to cancel'}
                        </strong>
                        <span>Do not add this object</span>
                    </span>
                </div>
            </Show>
        </div>
    );
}
