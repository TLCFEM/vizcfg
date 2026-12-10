import { Show, createSignal } from 'solid-js';
import type { PipelineController } from '../domain/pipeline';
import type { SchemaController } from '../domain/schema';
import { pluralize } from '../domain/format';
import SchemaSettings from './SchemaSettings';

interface CanvasMenuProps {
    schema: SchemaController;
    controller: PipelineController;
}

/** Object-schema controls that live in the top-right canvas stack. */
export default function CanvasMenu(props: CanvasMenuProps) {
    const [folded, set_folded] = createSignal(false);
    const toggle_label = () => (folded() ? 'Expand schema settings' : 'Collapse schema settings');

    return (
        <aside class="canvas-menu floating-panel" aria-label="Object schema settings">
            <div class="canvas-menu__header">
                <div class="canvas-menu__heading">
                    <span class="canvas-menu__eyebrow">Schema</span>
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
                <SchemaSettings schema={props.schema} controller={props.controller} />
            </Show>
        </aside>
    );
}
