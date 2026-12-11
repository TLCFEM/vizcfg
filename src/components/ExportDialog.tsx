import { For, createSignal, onCleanup } from 'solid-js';
import { Dialog } from './ark-ui';
import { Portal } from '@solidjs/web';
import type { PipelineController } from '../domain/pipeline';
import {
    EXPORT_FORMATS,
    config_to_yaml,
    nested_config_to_yaml,
    type ExportFormat,
} from '../domain/config';

interface ExportDialogProps {
    controller: PipelineController;
}

export default function ExportDialog(props: ExportDialogProps) {
    const [copied, set_copied] = createSignal(false);
    const [format, set_format] = createSignal<ExportFormat>('graph');
    let copied_timer: ReturnType<typeof setTimeout> | undefined;

    onCleanup(() => {
        if (copied_timer !== undefined) {
            clearTimeout(copied_timer);
        }
    });

    const format_option = () => EXPORT_FORMATS.find((option) => option.id === format())!;
    const yaml_text = () =>
        format() === 'graph'
            ? config_to_yaml(props.controller.export_config())
            : nested_config_to_yaml(props.controller.export_nested_config());

    async function copy_to_clipboard(): Promise<void> {
        try {
            await navigator.clipboard.writeText(yaml_text());

            if (copied_timer !== undefined) {
                clearTimeout(copied_timer);
            }

            set_copied(true);
            copied_timer = setTimeout(() => set_copied(false), 1400);
        } catch {
            set_copied(false);
        }
    }

    function download_yaml(): void {
        const blob = new Blob([yaml_text()], { type: 'text/yaml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = format_option().filename;
        anchor.style.display = 'none';

        // Some browsers ignore clicks on detached anchors, and revoking the URL
        // synchronously can cancel the download before it starts.
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 0);
    }

    return (
        <Dialog.Root lazyMount unmountOnExit>
            <Dialog.Trigger class="button button--primary">Export config</Dialog.Trigger>
            <Portal>
                <Dialog.Backdrop class="dialog-backdrop" />
                <Dialog.Positioner class="dialog-positioner">
                    <Dialog.Content class="dialog-content">
                        <Dialog.CloseTrigger class="dialog-close">×</Dialog.CloseTrigger>
                        <Dialog.Title class="dialog-title">Generated configuration</Dialog.Title>
                        <Dialog.Description class="dialog-description">
                            Choose the document shape, then copy or download it. Required fields
                            that are still empty are kept in the output so the validation state
                            stays visible.
                        </Dialog.Description>

                        <fieldset class="export-formats">
                            <legend class="export-formats__legend">Export mode</legend>
                            <div class="export-formats__options">
                                <For each={EXPORT_FORMATS}>
                                    {(option) => (
                                        <label
                                            class={[
                                                'export-format',
                                                { 'is-active': format() === option.id },
                                            ]}
                                        >
                                            <input
                                                type="radio"
                                                name="export-format"
                                                value={option.id}
                                                checked={format() === option.id}
                                                onChange={() => set_format(option.id)}
                                            />
                                            <span class="export-format__copy">
                                                <span class="export-format__label">
                                                    {option.label}
                                                </span>
                                                <span class="export-format__hint">
                                                    {option.description}
                                                </span>
                                            </span>
                                        </label>
                                    )}
                                </For>
                            </div>
                        </fieldset>

                        <pre class="dialog-code">{yaml_text()}</pre>

                        <div class="dialog-actions">
                            <button type="button" class="button" onClick={copy_to_clipboard}>
                                {copied() ? 'Copied' : 'Copy YAML'}
                            </button>
                            <button
                                type="button"
                                class="button button--primary"
                                onClick={download_yaml}
                            >
                                Download {format_option().filename}
                            </button>
                        </div>
                    </Dialog.Content>
                </Dialog.Positioner>
            </Portal>
        </Dialog.Root>
    );
}
