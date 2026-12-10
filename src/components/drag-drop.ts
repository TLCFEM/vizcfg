export const NODE_TYPE_MIME = 'application/x-pipeline-object-type';

/** Data the palette carries while an object is being dragged. */
export interface PaletteDragPayload {
    type_id: string;
    label: string;
    icon: string;
    color: string;
    slots: string;
    multi: boolean;
}

/** Payload broadcast when the pointer moves or is released. */
export interface PaletteDragDetail extends PaletteDragPayload {
    client_x: number;
    client_y: number;
    cancelled: boolean;
}

export const PALETTE_DRAG_START = 'vizcfg:palette-drag-start';
export const PALETTE_DRAG_MOVE = 'vizcfg:palette-drag-move';
export const PALETTE_DRAG_END = 'vizcfg:palette-drag-end';

export function write_node_drag_data(data_transfer: DataTransfer, type_id: string): void {
    data_transfer.setData(NODE_TYPE_MIME, type_id);
    data_transfer.setData('text/plain', type_id);
    data_transfer.effectAllowed = 'copy';
}

export function read_node_drag_data(data_transfer: DataTransfer): string | null {
    return data_transfer.getData(NODE_TYPE_MIME) || data_transfer.getData('text/plain') || null;
}

function dispatch_palette_drag(type: string, detail: PaletteDragDetail): void {
    if (typeof window === 'undefined') {
        return;
    }

    window.dispatchEvent(new CustomEvent<PaletteDragDetail>(type, { detail }));
}

/**
 * Pointer-driven palette dragging.
 *
 * Native HTML5 drag-and-drop is uneven across browsers: some old Chromium
 * releases cancel a drag when the tree item takes focus, Firefox refuses to
 * start a drag without synchronous data, and touch browsers do not implement
 * it at all. Tracking the pointer ourselves gives every browser the same
 * behaviour and lets the canvas receive a normalised drop event.
 */
export function create_palette_drag() {
    const DRAG_THRESHOLD = 5;

    let active: {
        payload: PaletteDragPayload;
        start_x: number;
        start_y: number;
        last_x: number;
        last_y: number;
        pointer_id: number | undefined;
        dragging: boolean;
        ghost: HTMLDivElement | null;
    } | null = null;

    function start(payload: PaletteDragPayload, event: PointerEvent | MouseEvent): void {
        if (typeof window === 'undefined') {
            return;
        }

        // Ignore secondary buttons. Touch/pen input reports button 0.
        if (event.button !== 0) {
            return;
        }

        // Browsers that support pointer events also deliver the compatibility
        // mousedown for the same press. Treat it as part of the drag already in
        // progress instead of cancelling and restarting it.
        if (
            active &&
            !active.dragging &&
            active.payload.type_id === payload.type_id &&
            active.start_x === event.clientX &&
            active.start_y === event.clientY
        ) {
            return;
        }

        finish(0, 0, true);

        active = {
            payload,
            start_x: event.clientX,
            start_y: event.clientY,
            last_x: event.clientX,
            last_y: event.clientY,
            pointer_id: 'pointerId' in event ? event.pointerId : undefined,
            dragging: false,
            ghost: null,
        };

        // Both pointer and compatibility mouse events are observed. Some
        // Firefox configurations ship the PointerEvent constructor without
        // delivering pointer input, and duplicate events are cheap to ignore.
        // Capture phase keeps elements from swallowing a release.
        window.addEventListener('pointermove', handle_move as EventListener, true);
        window.addEventListener('mousemove', handle_move as EventListener, true);
        window.addEventListener('pointerup', handle_up as EventListener, true);
        window.addEventListener('mouseup', handle_up as EventListener, true);
        window.addEventListener('pointercancel', handle_cancel);
        window.addEventListener('blur', handle_cancel);
        window.addEventListener('keydown', handle_key_down);
    }

    function handle_move(event: PointerEvent | MouseEvent): void {
        if (!active) {
            return;
        }

        if (
            active.pointer_id !== undefined &&
            'pointerId' in event &&
            event.pointerId !== active.pointer_id
        ) {
            return;
        }

        // A pointer move and its compatibility mouse move share coordinates.
        if (event.clientX === active.last_x && event.clientY === active.last_y) {
            return;
        }

        active.last_x = event.clientX;
        active.last_y = event.clientY;

        const delta_x = event.clientX - active.start_x;
        const delta_y = event.clientY - active.start_y;

        if (!active.dragging) {
            if (Math.hypot(delta_x, delta_y) < DRAG_THRESHOLD) {
                return;
            }

            active.dragging = true;
            active.ghost = create_ghost(active.payload);
            document.body.classList.add('is-palette-dragging');
            dispatch_palette_drag(
                PALETTE_DRAG_START,
                build_detail(active.payload, event.clientX, event.clientY, false),
            );
        }

        if (active.ghost) {
            active.ghost.style.left = `${event.clientX}px`;
            active.ghost.style.top = `${event.clientY}px`;
        }

        dispatch_palette_drag(
            PALETTE_DRAG_MOVE,
            build_detail(active.payload, event.clientX, event.clientY, false),
        );
    }

    function handle_up(event: PointerEvent | MouseEvent): void {
        if (!active) {
            return;
        }

        if (
            active.pointer_id !== undefined &&
            'pointerId' in event &&
            event.pointerId !== active.pointer_id
        ) {
            return;
        }

        finish(event.clientX, event.clientY, false);
    }

    function handle_cancel(): void {
        finish(0, 0, true);
    }

    function handle_key_down(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            finish(0, 0, true);
        }
    }

    function finish(client_x: number, client_y: number, cancelled: boolean): void {
        const current = active;
        if (!current) {
            return;
        }

        active = null;
        window.removeEventListener('pointermove', handle_move as EventListener, true);
        window.removeEventListener('mousemove', handle_move as EventListener, true);
        window.removeEventListener('pointerup', handle_up as EventListener, true);
        window.removeEventListener('mouseup', handle_up as EventListener, true);
        window.removeEventListener('pointercancel', handle_cancel);
        window.removeEventListener('blur', handle_cancel);
        window.removeEventListener('keydown', handle_key_down);

        current.ghost?.remove();
        document.body.classList.remove('is-palette-dragging');

        if (!current.dragging) {
            return;
        }

        dispatch_palette_drag(
            PALETTE_DRAG_END,
            build_detail(current.payload, client_x, client_y, cancelled),
        );
    }

    return {
        start,
        cancel: handle_cancel,
    };
}

function build_detail(
    payload: PaletteDragPayload,
    client_x: number,
    client_y: number,
    cancelled: boolean,
): PaletteDragDetail {
    return { ...payload, client_x, client_y, cancelled };
}

function create_ghost(payload: PaletteDragPayload): HTMLDivElement {
    const ghost = document.createElement('div');
    ghost.className = `palette-drag-ghost${payload.multi ? ' palette-drag-ghost--multi' : ''}`;
    ghost.setAttribute('aria-hidden', 'true');

    const icon = document.createElement('span');
    icon.className = 'palette-drag-ghost__icon';
    icon.textContent = payload.icon;
    icon.style.color = payload.color;

    const label = document.createElement('span');
    label.className = 'palette-drag-ghost__label';
    label.textContent = payload.label;

    const slots = document.createElement('span');
    slots.className = 'palette-drag-ghost__slots';
    slots.textContent = payload.slots;

    ghost.appendChild(icon);
    ghost.appendChild(label);
    ghost.appendChild(slots);
    document.body.appendChild(ghost);
    return ghost;
}
