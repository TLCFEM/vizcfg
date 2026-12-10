import { createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import type { ThemePreference } from './settings';

export type ResolvedTheme = 'light' | 'dark';

export const THEME_COLORS: Record<ResolvedTheme, string> = {
    light: '#eef3fa',
    dark: '#0b1020',
};

/** Resolve a preference against the current system appearance. */
export function resolve_theme(preference: ThemePreference, system_dark: boolean): ResolvedTheme {
    if (preference === 'system') {
        return system_dark ? 'dark' : 'light';
    }

    return preference;
}

function prefers_dark(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return true;
    }

    return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/**
 * Apply the chosen theme to the document and keep "system" in sync with the
 * operating system. The returned accessor resolves to the active appearance,
 * which is useful for callers that need to render theme-aware chrome.
 */
export function create_theme(preference: () => ThemePreference): () => ResolvedTheme {
    const [system_dark, set_system_dark] = createSignal(prefers_dark());

    onSettled(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
            return;
        }

        const media = window.matchMedia('(prefers-color-scheme: dark)');
        const handle_change = (event: MediaQueryListEvent) => set_system_dark(event.matches);

        set_system_dark(media.matches);
        media.addEventListener('change', handle_change);

        return () => media.removeEventListener('change', handle_change);
    });

    const resolved = createMemo(() => resolve_theme(preference(), system_dark()));

    createEffect(
        () => resolved(),
        (theme) => {
            if (typeof document === 'undefined') {
                return;
            }

            document.documentElement.dataset.theme = theme;
            document.documentElement.style.colorScheme = theme;

            const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
            if (meta) {
                meta.content = THEME_COLORS[theme];
            }
        },
    );

    return resolved;
}
