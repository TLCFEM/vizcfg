import type { CanvasSettings } from '../domain/settings';
import type { PipelineController } from '../domain/pipeline';
import ExportDialog from './ExportDialog';
import SettingsDialog from './SettingsDialog';

interface TopbarActionsProps {
    settings: CanvasSettings;
    controller: PipelineController;
}

/** Global workspace actions, kept in the topbar. */
export default function TopbarActions(props: TopbarActionsProps) {
    return (
        <div class="topbar__actions">
            <SettingsDialog settings={props.settings} />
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
    );
}
