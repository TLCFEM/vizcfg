import { Show, createSignal } from 'solid-js';
import type { CanvasSettings } from '../domain/settings';
import type { PipelineController } from '../domain/pipeline';
import type { SchemaController } from '../domain/schema';
import { pluralize } from '../domain/format';
import ExportDialog from './ExportDialog';
import SettingsDialog from './SettingsDialog';

interface CanvasMenuProps {
    settings: CanvasSettings;
    schema: SchemaController;
    controller: PipelineController;
}

/** Workspace actions that live in the top-right canvas stack. */
export default function CanvasMenu(props: CanvasMenuProps) {
    const [folded, set_folded] = createSignal(false);
    const toggle_label = () =>
        folded() ? 'Expand workspace actions' : 'Collapse workspace actions';

    return (
        <aside class="canvas-menu floating-panel" aria-label="Workspace actions">
            <div class="canvas-menu__header">
                <div class="canvas-menu__heading">
                    <span class="canvas-menu__eyebrow">Workspace</span>
                    <span class="canvas-menu__schema">
                        {props.schema.info().name} · v{props.schema.info().version} ·{' '}
                        {pluralize(props.schema.info().object_count, 'object')}
                    </span>
                </div>
                <button
                    type="button"
                    class="panel-fold"
                    title={toggle_label()}
                    aria-label={toggle_label()}
                    aria-expanded={folded() ? 'false' : 'true'}
                    onClick={() => set_folded((current) => !current)}
                >
                    <span aria-hidden="true">{folded() ? '⌄' : '⌃'}</span>
                </button>
            </div>

            <Show when={!folded()}>
                <div class="canvas-menu__actions">
                    <SettingsDialog
                        settings={props.settings}
                        schema={props.schema}
                        controller={props.controller}
                    />
                    <ExportDialog controller={props.controller} />
                    <button
                        type="button"
                        class="button"
                        title="Reflow all objects into columns"
                        onClick={() => props.controller.tidy_up()}
                    >
                        Tidy up
                    </button>
                    <button type="button" class="button" onClick={() => props.controller.reset()}>
                        Reset
                    </button>
                </div>
            </Show>
        </aside>
    );
}
