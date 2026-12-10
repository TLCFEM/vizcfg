import { afterEach, describe, expect, it } from 'vitest';
import { createSignal, flush } from 'solid-js';
import { render } from '@solidjs/web';
import { THEME_COLORS, create_theme, resolve_theme } from './theme';
import type { ThemePreference } from './settings';

const disposers: Array<() => void> = [];

function mount(preference: ThemePreference) {
    const [current, set_current] = createSignal(preference);
    const container = document.createElement('div');
    document.body.append(container);

    disposers.push(
        // The render callback is a component root; the signal is read through
        // create_theme rather than directly in this scope.
        // oxlint-disable-next-line solid/reactivity
        render(() => {
            const resolved = create_theme(current);
            return <span class="resolved">{resolved()}</span>;
        }, container),
    );
    flush();

    return { container, set_preference: set_current };
}

afterEach(() => {
    for (const dispose of disposers.splice(0)) {
        dispose();
    }
    delete document.documentElement.dataset.theme;
    document.documentElement.style.removeProperty('color-scheme');
    document.head.querySelector('meta[name="theme-color"]')?.remove();
    document.body.innerHTML = '';
});

describe('resolve_theme', () => {
    it('honours explicit light and dark choices', () => {
        expect(resolve_theme('light', true)).toBe('light');
        expect(resolve_theme('dark', false)).toBe('dark');
    });

    it('maps the system preference to the matching appearance', () => {
        expect(resolve_theme('system', true)).toBe('dark');
        expect(resolve_theme('system', false)).toBe('light');
    });
});

describe('create_theme', () => {
    it('writes the resolved theme and colour scheme to the document', () => {
        const meta = document.createElement('meta');
        meta.name = 'theme-color';
        document.head.append(meta);

        const mounted = mount('dark');

        expect(document.documentElement.dataset.theme).toBe('dark');
        expect(document.documentElement.style.colorScheme).toBe('dark');
        expect(meta.content).toBe(THEME_COLORS.dark);
        expect(mounted.container.textContent).toBe('dark');

        mounted.set_preference('light');
        flush();

        expect(document.documentElement.dataset.theme).toBe('light');
        expect(document.documentElement.style.colorScheme).toBe('light');
        expect(meta.content).toBe(THEME_COLORS.light);
        expect(mounted.container.textContent).toBe('light');
    });

    it('resolves the system choice against the media query', () => {
        const media_matches = window.matchMedia('(prefers-color-scheme: dark)').matches;

        const mounted = mount('system');

        expect(document.documentElement.dataset.theme).toBe(media_matches ? 'dark' : 'light');
        expect(mounted.container.textContent).toBe(media_matches ? 'dark' : 'light');
    });
});
