import { createSignal } from 'solid-js';
import { PIPELINE_NODE_HEIGHT, PIPELINE_NODE_WIDTH, type Point } from './graph';

/** Canvas grid spacing in content units. Also used as the snap step. */
export const GRID_SIZE = 24;

export type ThemePreference = 'system' | 'light' | 'dark';

export interface ThemeOption {
    value: ThemePreference;
    label: string;
    hint: string;
}

export const THEME_OPTIONS: readonly ThemeOption[] = [
    { value: 'system', label: 'System', hint: 'Follow the system appearance.' },
    { value: 'light', label: 'Light', hint: 'Always use the light theme.' },
    { value: 'dark', label: 'Dark', hint: 'Always use the dark theme.' },
];

export const THEME_STORAGE_KEY = 'vizcfg.theme';

export interface CanvasSettings {
    snap_to_grid: () => boolean;
    set_snap_to_grid: (enabled: boolean) => void;
    orthogonal_links: () => boolean;
    set_orthogonal_links: (enabled: boolean) => void;
    animate_flow: () => boolean;
    set_animate_flow: (enabled: boolean) => void;
    acyclic_required: () => boolean;
    set_acyclic_required: (enabled: boolean) => void;
    theme: () => ThemePreference;
    set_theme: (theme: ThemePreference) => void;
}

function read_stored_theme(): ThemePreference {
    try {
        if (typeof localStorage === 'undefined') {
            return 'system';
        }

        const stored = localStorage.getItem(THEME_STORAGE_KEY);
        if (stored === 'light' || stored === 'dark' || stored === 'system') {
            return stored;
        }
    } catch {
        // Storage can be unavailable in private modes; the default still works.
    }

    return 'system';
}

function store_theme(theme: ThemePreference): void {
    try {
        if (typeof localStorage === 'undefined') {
            return;
        }

        localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
        // A blocked storage write should not break the theme toggle.
    }
}

/**
 * Canvas preferences live for the whole session. They are deliberately kept
 * outside the pipeline so resetting the graph does not change the workspace.
 * The theme is the exception: it is persisted so reopening the app keeps the
 * chosen appearance.
 */
export function create_canvas_settings(): CanvasSettings {
    const [snap_to_grid, set_snap_to_grid] = createSignal(false);
    const [orthogonal_links, set_orthogonal_links] = createSignal(false);
    const [animate_flow, set_animate_flow] = createSignal(false);
    const [acyclic_required, set_acyclic_required] = createSignal(true);
    const [theme, set_theme] = createSignal<ThemePreference>(read_stored_theme());

    const update_theme = (next: ThemePreference): void => {
        set_theme(next);
        store_theme(next);
    };

    return {
        snap_to_grid,
        set_snap_to_grid,
        orthogonal_links,
        set_orthogonal_links,
        animate_flow,
        set_animate_flow,
        acyclic_required,
        set_acyclic_required,
        theme,
        set_theme: update_theme,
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
