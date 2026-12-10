import { For, Show, createSignal } from 'solid-js';
import { Dialog } from './ark-ui';
import { Portal } from '@solidjs/web';
import { GRID_SIZE, THEME_OPTIONS, type CanvasSettings } from '../domain/settings';
import type { SchemaController } from '../domain/schema';
import type { ObjectTypeRegistry } from '../domain/object-type';
import type { PipelineController } from '../domain/pipeline';

interface SettingsDialogProps {
    settings: CanvasSettings;
    schema?: SchemaController;
    controller?: PipelineController;
}

/** File.text() is standard, but FileReader keeps older test environments happy. */
function read_file(file: File): Promise<string> {
    if (typeof file.text === 'function') {
        return file.text();
    }

    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.addEventListener('load', () => resolve(String(reader.result ?? '')));
        reader.addEventListener('error', () => reject(reader.error));
        reader.readAsText(file);
    });
}

export default function SettingsDialog(props: SettingsDialogProps) {
    const [canvas_note, set_canvas_note] = createSignal('');

    function apply_to_canvas(registry?: ObjectTypeRegistry): void {
        if (!props.controller) {
            return;
        }

        const update = props.controller.apply_schema(registry);
        const changes: string[] = [];

        if (update.updated > 0) {
            changes.push(`${update.updated} object${update.updated === 1 ? '' : 's'} updated`);
        }
        if (update.removed > 0) {
            changes.push(`${update.removed} object${update.removed === 1 ? '' : 's'} removed`);
        }
        if (update.edges_removed > 0) {
            changes.push(
                `${update.edges_removed} link${update.edges_removed === 1 ? '' : 's'} removed`,
            );
        }

        set_canvas_note(
            changes.length > 0
                ? `Canvas updated — ${changes.join(', ')}.`
                : 'Canvas already matches the loaded schema.',
        );
    }

    async function handle_schema_file(event: Event): Promise<void> {
        const input = event.currentTarget as HTMLInputElement;
        const file = input.files?.[0];
        input.value = '';

        if (!file || !props.schema) {
            return;
        }

        set_canvas_note('');

        let source: string;
        try {
            source = await read_file(file);
        } catch {
            set_canvas_note(`Could not read ${file.name}.`);
            return;
        }

        const result = props.schema.load_text(source, file.name);
        if (result.ok) {
            apply_to_canvas(result.registry);
        }
    }

    function load_pal_example(): void {
        if (!props.schema) {
            return;
        }

        set_canvas_note('');
        const result = props.schema.load_pal_example();
        if (result.ok) {
            apply_to_canvas(result.registry);
        }
    }

    function restore_default(): void {
        if (!props.schema) {
            return;
        }

        set_canvas_note('');
        const result = props.schema.load_default();
        if (result.ok) {
            apply_to_canvas(result.registry);
        }
    }

    return (
        <Dialog.Root lazyMount unmountOnExit>
            <Dialog.Trigger class="button" title="Workspace settings">
                <span aria-hidden="true">⚙</span> Settings
            </Dialog.Trigger>
            <Portal>
                <Dialog.Backdrop class="dialog-backdrop" />
                <Dialog.Positioner class="dialog-positioner">
                    <Dialog.Content class="dialog-content dialog-content--settings">
                        <Dialog.CloseTrigger class="dialog-close">×</Dialog.CloseTrigger>
                        <Dialog.Title class="dialog-title">Settings</Dialog.Title>
                        <Dialog.Description class="dialog-description">
                            Workspace behaviour and the object schema used by the canvas.
                        </Dialog.Description>

                        <div class="settings-list">
                            <div class="settings-row settings-row--control">
                                <span class="settings-row__copy">
                                    <span class="settings-row__title">Theme</span>
                                    <span class="settings-row__hint">
                                        Follow the system appearance or force light or dark.
                                    </span>
                                </span>
                                <div class="theme-choice" role="group" aria-label="Theme">
                                    <For each={THEME_OPTIONS}>
                                        {(option) => (
                                            <button
                                                type="button"
                                                class={[
                                                    'theme-choice__option',
                                                    {
                                                        'is-active':
                                                            props.settings.theme() === option.value,
                                                    },
                                                ]}
                                                title={option.hint}
                                                aria-pressed={
                                                    props.settings.theme() === option.value
                                                        ? 'true'
                                                        : 'false'
                                                }
                                                onClick={() =>
                                                    props.settings.set_theme(option.value)
                                                }
                                            >
                                                {option.label}
                                            </button>
                                        )}
                                    </For>
                                </div>
                            </div>

                            <label class="settings-row">
                                <span class="settings-row__copy">
                                    <span class="settings-row__title">Snap to grid</span>
                                    <span class="settings-row__hint">
                                        Align dropped and dragged objects to the {GRID_SIZE}px grid.
                                    </span>
                                </span>
                                <span class="switch-field settings-row__switch">
                                    <input
                                        type="checkbox"
                                        checked={props.settings.snap_to_grid()}
                                        onChange={(event) =>
                                            props.settings.set_snap_to_grid(
                                                event.currentTarget.checked,
                                            )
                                        }
                                    />
                                    <span class="switch-field__track">
                                        <span class="switch-field__thumb" />
                                    </span>
                                </span>
                            </label>

                            <label class="settings-row">
                                <span class="settings-row__copy">
                                    <span class="settings-row__title">
                                        Horizontal / vertical links
                                    </span>
                                    <span class="settings-row__hint">
                                        Route links as right-angled segments instead of curves.
                                    </span>
                                </span>
                                <span class="switch-field settings-row__switch">
                                    <input
                                        type="checkbox"
                                        checked={props.settings.orthogonal_links()}
                                        onChange={(event) =>
                                            props.settings.set_orthogonal_links(
                                                event.currentTarget.checked,
                                            )
                                        }
                                    />
                                    <span class="switch-field__track">
                                        <span class="switch-field__thumb" />
                                    </span>
                                </span>
                            </label>

                            <label class="settings-row">
                                <span class="settings-row__copy">
                                    <span class="settings-row__title">Acyclic graph only</span>
                                    <span class="settings-row__hint">
                                        Reject links that would create a loop and highlight any
                                        existing loop on the canvas.
                                    </span>
                                </span>
                                <span class="switch-field settings-row__switch">
                                    <input
                                        type="checkbox"
                                        checked={props.settings.acyclic_required()}
                                        onChange={(event) =>
                                            props.settings.set_acyclic_required(
                                                event.currentTarget.checked,
                                            )
                                        }
                                    />
                                    <span class="switch-field__track">
                                        <span class="switch-field__thumb" />
                                    </span>
                                </span>
                            </label>
                        </div>

                        <Show when={props.schema}>
                            <section
                                class="settings-section"
                                aria-labelledby="settings-schema-title"
                            >
                                <div class="settings-section__header">
                                    <h3 class="settings-section__title" id="settings-schema-title">
                                        Object schema
                                    </h3>
                                    <span class="settings-section__meta">
                                        {props.schema!.info().name} · v
                                        {props.schema!.info().version} ·{' '}
                                        {props.schema!.info().object_count} objects
                                    </span>
                                </div>

                                <p class="settings-row__hint">
                                    Upload a YAML or JSON schema to replace the object library.
                                    Objects already on the canvas are rebound when their type id is
                                    still declared; objects with unknown types are removed.
                                </p>

                                <div class="settings-schema__actions">
                                    <label class="button settings-schema__upload">
                                        <input
                                            class="visually-hidden"
                                            type="file"
                                            accept=".yaml,.yml,.json,application/json,application/x-yaml,text/yaml"
                                            onChange={handle_schema_file}
                                        />
                                        ⇪ Upload schema
                                    </label>
                                    <button type="button" class="button" onClick={load_pal_example}>
                                        Load PAL example
                                    </button>
                                    <button
                                        type="button"
                                        class="button settings-schema__restore"
                                        onClick={restore_default}
                                    >
                                        Restore default
                                    </button>
                                </div>

                                <div class="settings-schema__source">
                                    <span class="settings-section__meta">
                                        Source: {props.schema!.info().source}
                                    </span>
                                    <span class="settings-section__meta">
                                        {props.schema!.registry().schema_name} ·{' '}
                                        {props.schema!.registry().all().length} registered types
                                    </span>
                                </div>

                                <Show when={props.schema!.error()}>
                                    <p
                                        class="settings-schema__message settings-schema__message--error"
                                        role="alert"
                                    >
                                        {props.schema!.error()}
                                    </p>
                                </Show>
                                <Show when={props.schema!.status()}>
                                    <p class="settings-schema__message settings-schema__message--ok">
                                        {props.schema!.status()}
                                    </p>
                                </Show>
                                <Show when={canvas_note()}>
                                    <p class="settings-schema__message">{canvas_note()}</p>
                                </Show>
                            </section>
                        </Show>

                        <div class="dialog-actions">
                            <Dialog.CloseTrigger class="button button--primary">
                                Done
                            </Dialog.CloseTrigger>
                        </div>
                    </Dialog.Content>
                </Dialog.Positioner>
            </Portal>
        </Dialog.Root>
    );
}
