import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush } from 'solid-js';
import {
    GRID_SIZE,
    THEME_STORAGE_KEY,
    create_canvas_settings,
    snap_center,
    snap_position,
    snap_value,
} from '../../src/domain/settings';
import { PIPELINE_NODE_HEIGHT, PIPELINE_NODE_WIDTH } from '../../src/domain/graph';

afterEach(() => {
    localStorage.removeItem(THEME_STORAGE_KEY);
});

describe('canvas settings', () => {
    it('defaults to curved links, no snapping, animated flow, and acyclic graphs', () => {
        const settings = create_canvas_settings();

        expect(settings.snap_to_grid()).toBe(false);
        expect(settings.orthogonal_links()).toBe(false);
        expect(settings.animate_flow()).toBe(true);
        expect(settings.acyclic_required()).toBe(true);
        expect(settings.theme()).toBe('system');
    });

    it('stores the snap toggle reactively', () => {
        const settings = create_canvas_settings();

        settings.set_snap_to_grid(true);
        flush();
        expect(settings.snap_to_grid()).toBe(true);

        settings.set_snap_to_grid(false);
        flush();
        expect(settings.snap_to_grid()).toBe(false);
    });

    it('stores the link-routing toggle reactively', () => {
        const settings = create_canvas_settings();

        settings.set_orthogonal_links(true);
        flush();
        expect(settings.orthogonal_links()).toBe(true);

        settings.set_orthogonal_links(false);
        flush();
        expect(settings.orthogonal_links()).toBe(false);
    });

    it('stores the data-flow animation toggle reactively', () => {
        const settings = create_canvas_settings();

        settings.set_animate_flow(true);
        flush();
        expect(settings.animate_flow()).toBe(true);

        settings.set_animate_flow(false);
        flush();
        expect(settings.animate_flow()).toBe(false);
    });

    it('stores the acyclic toggle reactively', () => {
        const settings = create_canvas_settings();

        settings.set_acyclic_required(false);
        flush();
        expect(settings.acyclic_required()).toBe(false);

        settings.set_acyclic_required(true);
        flush();
        expect(settings.acyclic_required()).toBe(true);
    });

    it('stores the theme preference reactively and persists it', () => {
        const settings = create_canvas_settings();

        settings.set_theme('light');
        flush();
        expect(settings.theme()).toBe('light');
        expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');

        settings.set_theme('dark');
        flush();
        expect(settings.theme()).toBe('dark');
        expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

        settings.set_theme('system');
        flush();
        expect(settings.theme()).toBe('system');
    });

    it('restores a stored theme preference', () => {
        localStorage.setItem(THEME_STORAGE_KEY, 'dark');

        expect(create_canvas_settings().theme()).toBe('dark');
    });

    it('ignores an unrecognized stored theme', () => {
        localStorage.setItem(THEME_STORAGE_KEY, 'purple');

        expect(create_canvas_settings().theme()).toBe('system');
    });

    it('falls back to system when storage is unavailable', () => {
        vi.stubGlobal('localStorage', undefined);
        try {
            const settings = create_canvas_settings();

            expect(settings.theme()).toBe('system');
            expect(() => settings.set_theme('light')).not.toThrow();
            flush();
            expect(settings.theme()).toBe('light');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('survives a storage read that throws', () => {
        vi.stubGlobal('localStorage', {
            getItem: () => {
                throw new Error('blocked');
            },
        });
        try {
            expect(create_canvas_settings().theme()).toBe('system');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('survives a storage write that throws', () => {
        vi.stubGlobal('localStorage', {
            getItem: () => null,
            setItem: () => {
                throw new Error('blocked');
            },
        });
        try {
            const settings = create_canvas_settings();

            expect(() => settings.set_theme('dark')).not.toThrow();
            flush();
            expect(settings.theme()).toBe('dark');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('keeps the toggles independent of each other', () => {
        const settings = create_canvas_settings();

        settings.set_snap_to_grid(true);
        flush();
        expect(settings.orthogonal_links()).toBe(false);

        settings.set_orthogonal_links(true);
        settings.set_animate_flow(true);
        settings.set_acyclic_required(false);
        settings.set_snap_to_grid(false);
        flush();

        expect(settings.snap_to_grid()).toBe(false);
        expect(settings.orthogonal_links()).toBe(true);
        expect(settings.animate_flow()).toBe(true);
        expect(settings.acyclic_required()).toBe(false);
    });

    it('gives every settings instance its own state', () => {
        const first = create_canvas_settings();
        const second = create_canvas_settings();

        first.set_snap_to_grid(true);
        flush();

        expect(first.snap_to_grid()).toBe(true);
        expect(second.snap_to_grid()).toBe(false);
    });
});

describe('snap_value', () => {
    it('rounds to the nearest grid line', () => {
        expect(snap_value(0)).toBe(0);
        expect(snap_value(GRID_SIZE)).toBe(GRID_SIZE);
        expect(snap_value(GRID_SIZE / 2 - 1)).toBe(0);
        expect(snap_value(GRID_SIZE / 2)).toBe(GRID_SIZE);
        expect(snap_value(GRID_SIZE * 3.49)).toBe(GRID_SIZE * 3);
        expect(snap_value(GRID_SIZE * 3.51)).toBe(GRID_SIZE * 4);
    });

    it('rounds negative coordinates symmetrically', () => {
        expect(snap_value(-1)).toBe(0);
        expect(snap_value(-GRID_SIZE)).toBe(-GRID_SIZE);
        expect(snap_value(-GRID_SIZE / 2 - 1)).toBe(-GRID_SIZE);
        expect(snap_value(-GRID_SIZE * 2.6)).toBe(-GRID_SIZE * 3);
    });

    it('uses the same step as the canvas grid', () => {
        expect(GRID_SIZE).toBe(24);
    });
});

describe('snap_position', () => {
    it('returns the original object when snapping is disabled', () => {
        const position = { x: 13, y: -7 };

        expect(snap_position(position, false)).toBe(position);
    });

    it('snaps both axes when snapping is enabled', () => {
        expect(snap_position({ x: 13, y: -7 }, true)).toEqual({ x: 24, y: 0 });
        expect(snap_position({ x: -13, y: 37 }, true)).toEqual({ x: -24, y: 48 });
    });

    it('produces coordinates that are exact multiples of the grid', () => {
        const snapped = snap_position({ x: 101.5, y: 234.25 }, true);

        expect(snapped.x % GRID_SIZE).toBe(0);
        expect(snapped.y % GRID_SIZE).toBe(0);
    });
});

describe('snap_center', () => {
    it('returns the original object when snapping is disabled', () => {
        const center = { x: 13, y: -7 };

        expect(snap_center(center, false)).toBe(center);
    });

    it('snaps the resulting top-left corner rather than the centre', () => {
        const center = {
            x: PIPELINE_NODE_WIDTH / 2 + GRID_SIZE * 2 + 5,
            y: PIPELINE_NODE_HEIGHT / 2 + GRID_SIZE * 3 - 5,
        };
        const snapped = snap_center(center, true);

        expect(snapped.x - PIPELINE_NODE_WIDTH / 2).toBe(GRID_SIZE * 2);
        expect(snapped.y - PIPELINE_NODE_HEIGHT / 2).toBe(GRID_SIZE * 3);
    });

    it('round-trips through the centre conversion used by add_node', () => {
        const center = { x: 500, y: 300 };
        const snapped = snap_center(center, true);
        const top_left = {
            x: Math.round(snapped.x - PIPELINE_NODE_WIDTH / 2),
            y: Math.round(snapped.y - PIPELINE_NODE_HEIGHT / 2),
        };

        expect(top_left.x % GRID_SIZE).toBe(0);
        expect(top_left.y % GRID_SIZE).toBe(0);
    });
});
