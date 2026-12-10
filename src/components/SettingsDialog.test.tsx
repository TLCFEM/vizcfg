import { afterEach, describe, expect, it } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import SettingsDialog from './SettingsDialog';
import { THEME_STORAGE_KEY, create_canvas_settings } from '../domain/settings';

const disposers: Array<() => void> = [];

function mount(settings = create_canvas_settings()) {
    const container = document.createElement('div');
    document.body.append(container);
    disposers.push(render(() => <SettingsDialog settings={settings} />, container));

    return { container, settings };
}

function button_with_text(label: string): HTMLButtonElement | undefined {
    return [...document.querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => button.textContent?.trim() === label,
    );
}

afterEach(() => {
    // Dispose previous roots so portals and Ark listeners cannot leak into the
    // next test and answer clicks with a stale settings object.
    for (const dispose of disposers.splice(0)) {
        dispose();
    }
    localStorage.removeItem(THEME_STORAGE_KEY);
    document.body.innerHTML = '';
});

/**
 * Ark's dialog mounts its lazy content after a microtask/frame, so wait for
 * the portal rather than asserting on the click synchronously.
 */
async function open(container: HTMLElement): Promise<HTMLElement> {
    const trigger = container.querySelector('button')!;
    trigger.click();
    flush();

    for (let attempt = 0; attempt < 20; attempt += 1) {
        const dialog = document.querySelector<HTMLElement>('.dialog-content--settings');
        if (dialog) {
            // Let the portal finish mounting and binding handlers before the
            // test starts interacting with the switches.
            await new Promise((resolve) => setTimeout(resolve, 20));
            flush();
            return dialog;
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
        flush();
    }

    throw new Error('Settings dialog did not open.');
}

function switches(): HTMLInputElement[] {
    return [...document.querySelectorAll<HTMLInputElement>('.settings-row input')];
}

function toggle(input: HTMLInputElement, checked: boolean): void {
    input.checked = checked;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    flush();
}

describe('SettingsDialog', () => {
    it('renders a trigger and hides the dialog initially', () => {
        const { container } = mount();
        const trigger = container.querySelector('button');

        expect(trigger?.textContent).toContain('Settings');
        expect(document.querySelector('.dialog-content--settings')).toBeNull();
    });

    it('opens a dialog describing the workspace toggles', async () => {
        const { container } = mount();
        const dialog = await open(container);

        expect(dialog.textContent).toContain('Snap to grid');
        expect(dialog.textContent).toContain('Horizontal / vertical links');
        expect(dialog.textContent).toContain('Acyclic graph only');
        expect(dialog.textContent).toContain('Animate data flow');
        expect(dialog.textContent).toContain('24px grid');
        expect(dialog.textContent).not.toContain('Object schema');
        expect(switches()).toHaveLength(4);
    });

    it('switches between system, light, and dark themes', async () => {
        const { container, settings } = mount();
        const dialog = await open(container);

        expect(dialog.textContent).toContain('Theme');
        expect(dialog.textContent).toContain('Follow the system appearance');
        expect(settings.theme()).toBe('system');
        expect(button_with_text('System')?.getAttribute('aria-pressed')).toBe('true');

        button_with_text('Light')!.click();
        flush();

        expect(settings.theme()).toBe('light');
        expect(button_with_text('Light')?.getAttribute('aria-pressed')).toBe('true');
        expect(button_with_text('System')?.getAttribute('aria-pressed')).toBe('false');

        button_with_text('Dark')!.click();
        flush();

        expect(settings.theme()).toBe('dark');
        expect(button_with_text('Dark')?.getAttribute('aria-pressed')).toBe('true');
        expect(button_with_text('Light')?.getAttribute('aria-pressed')).toBe('false');
    });

    it('shows the current setting values and toggles snapping', async () => {
        const { container, settings } = mount();
        const dialog = await open(container);
        const [snap] = switches();

        expect(snap.checked).toBe(false);
        expect(dialog.textContent).toContain('Route links as right-angled');

        toggle(snap, true);

        expect(settings.snap_to_grid()).toBe(true);
        expect(switches()[0].checked).toBe(true);

        toggle(switches()[0], false);

        expect(settings.snap_to_grid()).toBe(false);
    });

    it('toggles orthogonal links without touching snapping', async () => {
        const { container, settings } = mount();
        await open(container);
        const [, orthogonal] = switches();

        toggle(orthogonal, true);

        expect(settings.orthogonal_links()).toBe(true);
        expect(settings.snap_to_grid()).toBe(false);
        expect(switches()[1].checked).toBe(true);
    });

    it('toggles acyclic enforcement without touching the other settings', async () => {
        const { container, settings } = mount();
        const dialog = await open(container);
        const [, , acyclic] = switches();

        expect(dialog.textContent).toContain('Reject links that would create a loop');

        toggle(acyclic, false);

        expect(settings.acyclic_required()).toBe(false);
        expect(settings.snap_to_grid()).toBe(false);
        expect(settings.orthogonal_links()).toBe(false);
        expect(switches()[2].checked).toBe(false);
    });

    it('toggles data-flow animation without touching the other settings', async () => {
        const { container, settings } = mount();
        await open(container);
        const [, , , animate] = switches();

        toggle(animate, true);

        expect(settings.animate_flow()).toBe(true);
        expect(settings.snap_to_grid()).toBe(false);
        expect(settings.orthogonal_links()).toBe(false);
        expect(settings.acyclic_required()).toBe(true);
        expect(switches()[3].checked).toBe(true);
    });

    it('reflects settings that were already enabled', async () => {
        const settings = create_canvas_settings();
        settings.set_snap_to_grid(true);
        settings.set_orthogonal_links(true);
        settings.set_animate_flow(true);
        flush();

        const { container } = mount(settings);
        await open(container);

        expect(switches().map((input) => input.checked)).toEqual([true, true, true, true]);

        settings.set_acyclic_required(false);
        flush();

        expect(switches().map((input) => input.checked)).toEqual([true, true, false, true]);
    });
});
