import { Show, createSignal } from 'solid-js';
import type { PipelineController } from '../domain/pipeline';
import type { SchemaController } from '../domain/schema';
import { pluralize } from '../domain/format';
import ConfigImport from './ConfigImport';
import ExportDialog from './ExportDialog';
import SchemaSettings from './SchemaSettings';

interface CanvasMenuProps {
    schema: SchemaController;
    controller: PipelineController;
}

/** Workspace tools and schema controls in the top-right canvas stack. */
export default function CanvasMenu(props: CanvasMenuProps) {
    const [folded, set_folded] = createSignal(false);
    const toggle_label = () => (folded() ? 'Expand workspace panel' : 'Collapse workspace panel');

    return (
        <aside class="canvas-menu floating-panel" aria-label="Workspace panel">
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
                <div class="canvas-menu__body">
                    <section class="canvas-menu__section" aria-labelledby="canvas-actions-title">
                        <div class="settings-section__header">
                            <h3 class="settings-section__title" id="canvas-actions-title">
                                Pipeline
                            </h3>
                            <span class="settings-section__meta">
                                Import, export, arrange, or clear
                            </span>
                        </div>
                        <div class="canvas-menu__actions">
                            <ExportDialog controller={props.controller} />
                            <ConfigImport controller={props.controller} />
                            <button
                                type="button"
                                class="button"
                                title="Reflow all objects into columns"
                                onClick={() => props.controller.tidy_up()}
                            >
                                Tidy up
                            </button>
                            <button
                                type="button"
                                class="button"
                                title="Clear the canvas"
                                onClick={() => props.controller.reset()}
                            >
                                Reset
                            </button>
                        </div>
                    </section>

                    <SchemaSettings schema={props.schema} controller={props.controller} />
                </div>
            </Show>
        </aside>
    );
}
