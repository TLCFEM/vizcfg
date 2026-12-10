import { Show, createSignal } from 'solid-js';
import type { SchemaController, SchemaLoadResult } from '../domain/schema';
import type { ObjectTypeRegistry } from '../domain/object-type';
import type { PipelineController } from '../domain/pipeline';
import { pluralize } from '../domain/format';

interface SchemaSettingsProps {
    schema: SchemaController;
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

/** Object-schema controls shown in the top-right workspace panel. */
export default function SchemaSettings(props: SchemaSettingsProps) {
    const [canvas_note, set_canvas_note] = createSignal('');
    let file_input: HTMLInputElement | undefined;

    function apply_to_canvas(registry?: ObjectTypeRegistry): void {
        if (!props.controller) {
            return;
        }

        const update = props.controller.apply_schema(registry);
        const changes: string[] = [];

        if (update.updated > 0) {
            changes.push(`${pluralize(update.updated, 'object')} updated`);
        }
        if (update.removed > 0) {
            changes.push(`${pluralize(update.removed, 'object')} removed`);
        }
        if (update.edges_removed > 0) {
            changes.push(`${pluralize(update.edges_removed, 'link')} removed`);
        }

        set_canvas_note(
            changes.length > 0
                ? `Canvas updated — ${changes.join(', ')}.`
                : 'Canvas already matches the loaded schema.',
        );
    }

    function apply_result(result: SchemaLoadResult): void {
        if (result.ok) {
            apply_to_canvas(result.registry);
        }
    }

    function run_schema_load(load: (schema: SchemaController) => SchemaLoadResult): void {
        set_canvas_note('');
        apply_result(load(props.schema));
    }

    function handle_schema_choice(event: Event): void {
        const select = event.currentTarget as HTMLSelectElement;
        const choice = select.value;
        select.value = '';

        if (choice === 'pal') {
            run_schema_load((controller) => controller.load_pal_example());
        } else if (choice === 'custom') {
            set_canvas_note('');
            file_input?.click();
        }
    }

    async function handle_schema_file(event: Event): Promise<void> {
        const input = event.currentTarget as HTMLInputElement;
        const file = input.files?.[0];
        input.value = '';

        if (!file) {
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

        apply_result(props.schema.load_text(source, file.name));
    }

    return (
        <section class="settings-section schema-settings" aria-labelledby="settings-schema-title">
            <div class="settings-section__header">
                <h3 class="settings-section__title" id="settings-schema-title">
                    Object schema
                </h3>
                <button
                    type="button"
                    class="settings-schema__restore"
                    title="Restore the bundled default schema"
                    onClick={() => run_schema_load((controller) => controller.load_default())}
                >
                    Restore default
                </button>
            </div>

            <p class="settings-row__hint">
                Load a YAML or JSON schema to replace the object library. Objects already on the
                canvas are rebound when their type id is still declared; objects with unknown types
                are removed.
            </p>

            <label class="settings-schema__load">
                <span class="settings-schema__load-label">Load schema</span>
                <select
                    class="settings-schema__select"
                    aria-label="Load schema"
                    onChange={handle_schema_choice}
                >
                    <option value="">Choose a source…</option>
                    <option value="pal">PAL example</option>
                    <option value="custom">Custom file…</option>
                </select>
            </label>

            <input
                ref={file_input}
                class="visually-hidden"
                type="file"
                accept=".yaml,.yml,.json,application/json,application/x-yaml,text/yaml"
                onChange={handle_schema_file}
            />

            <div class="settings-schema__source">
                <span class="settings-section__meta">Source: {props.schema.info().source}</span>
                <span class="settings-section__meta">
                    {props.schema.registry().schema_name} ·{' '}
                    {pluralize(props.schema.registry().all().length, 'registered type')}
                </span>
            </div>

            <Show when={props.schema.error()}>
                <p class="settings-schema__message settings-schema__message--error" role="alert">
                    {props.schema.error()}
                </p>
            </Show>
            <Show when={props.schema.status()}>
                <p class="settings-schema__message settings-schema__message--ok">
                    {props.schema.status()}
                </p>
            </Show>
            <Show when={canvas_note()}>
                <p class="settings-schema__message">{canvas_note()}</p>
            </Show>
        </section>
    );
}
