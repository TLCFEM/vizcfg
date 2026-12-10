import { createSignal } from 'solid-js';
import { PIPELINE_NODE_HEIGHT, PIPELINE_NODE_WIDTH, type Point } from './graph';

/** Canvas grid spacing in content units. Also used as the snap step. */
export const GRID_SIZE = 24;

export interface CanvasSettings {
    snap_to_grid: () => boolean;
    set_snap_to_grid: (enabled: boolean) => void;
    orthogonal_links: () => boolean;
    set_orthogonal_links: (enabled: boolean) => void;
    acyclic_required: () => boolean;
    set_acyclic_required: (enabled: boolean) => void;
}

/**
 * Canvas preferences live for the whole session. They are deliberately kept
 * outside the pipeline so resetting the graph does not change the workspace.
 */
export function create_canvas_settings(): CanvasSettings {
    const [snap_to_grid, set_snap_to_grid] = createSignal(false);
    const [orthogonal_links, set_orthogonal_links] = createSignal(false);
    const [acyclic_required, set_acyclic_required] = createSignal(true);

    return {
        snap_to_grid,
        set_snap_to_grid,
        orthogonal_links,
        set_orthogonal_links,
        acyclic_required,
        set_acyclic_required,
    };
}

/** Round a content coordinate to the nearest grid line. */
export function snap_value(value: number): number {
    const snapped = Math.round(value / GRID_SIZE) * GRID_SIZE;

    // Avoid returning negative zero, which would leak into serialized positions.
    return snapped === 0 ? 0 : snapped;
}

/** Snap the top-left corner of a card while leaving other positions untouched. */
export function snap_position(position: Point, enabled: boolean): Point {
    if (!enabled) {
        return position;
    }

    return { x: snap_value(position.x), y: snap_value(position.y) };
}

/**
 * add_node works from the object centre, so snap the resulting top-left corner
 * instead of the centre to keep objects on the grid.
 */
export function snap_center(center: Point, enabled: boolean): Point {
    if (!enabled) {
        return center;
    }

    return {
        x: snap_value(center.x - PIPELINE_NODE_WIDTH / 2) + PIPELINE_NODE_WIDTH / 2,
        y: snap_value(center.y - PIPELINE_NODE_HEIGHT / 2) + PIPELINE_NODE_HEIGHT / 2,
    };
}
