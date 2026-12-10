import { Show, createSignal } from 'solid-js';
import { parse_pipeline_config } from '../domain/config';
import type { PipelineController } from '../domain/pipeline';
import { read_text_file } from './read-file';

interface ConfigImportProps {
    controller: PipelineController;
}

/** Upload an exported YAML/JSON configuration and rebuild the canvas. */
export default function ConfigImport(props: ConfigImportProps) {
    const [note, set_note] = createSignal<string | null>(null);
    const [error, set_error] = createSignal<string | null>(null);
    let file_input: HTMLInputElement | undefined;

    function open_picker(): void {
        set_note(null);
        set_error(null);
        file_input?.click();
    }

    async function handle_config_file(event: Event): Promise<void> {
        const input = event.currentTarget as HTMLInputElement;
        const file = input.files?.[0];
        input.value = '';

        if (!file) {
            return;
        }

        set_note(null);
        set_error(null);

        let source: string;
        try {
            source = await read_text_file(file);
        } catch {
            set_error(`Could not read ${file.name}.`);
            return;
        }

        try {
            const config = parse_pipeline_config(source, file.name);
            const result = props.controller.load_config(config);

            if (result.ok) {
                set_note(result.message);
            } else {
                set_error(result.message);
            }
        } catch (issue) {
            set_error(issue instanceof Error ? issue.message : String(issue));
        }
    }

    return (
        <>
            <button
                type="button"
                class="button"
                title="Load a YAML or JSON configuration file"
                onClick={open_picker}
            >
                Import config
            </button>

            <input
                ref={file_input}
                class="visually-hidden"
                type="file"
                accept=".yaml,.yml,.json,application/json,application/x-yaml,text/yaml"
                onChange={handle_config_file}
            />

            <Show when={error()}>
                <p class="config-import__message config-import__message--error" role="alert">
                    {error()}
                </p>
            </Show>
            <Show when={note()}>
                <p class="config-import__message">{note()}</p>
            </Show>
        </>
    );
}
