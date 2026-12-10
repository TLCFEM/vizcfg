import { onSettled } from 'solid-js';
import Canvas from './components/Canvas';
import ConnectionToolbar from './components/ConnectionToolbar';
import ExportDialog from './components/ExportDialog';
import Inspector from './components/Inspector';
import Palette from './components/Palette';
import SettingsDialog from './components/SettingsDialog';
import { create_connection_tool } from './domain/connection-tool';
import { create_pipeline_controller } from './domain/pipeline';
import { create_schema_controller } from './domain/schema';
import { create_canvas_settings } from './domain/settings';
import { create_theme } from './domain/theme';
import './App.css';

export default function App() {
    const schemas = create_schema_controller();
    const settings = create_canvas_settings();
    create_theme(settings.theme);
    const controller = create_pipeline_controller(schemas.registry, {
        enforce_acyclic: settings.acyclic_required,
    });
    const connection_tool = create_connection_tool(controller);
    const stats = () => controller.stats();

    onSettled(() => {
        const handle_key_down = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                connection_tool.cancel();
            }
        };

        window.addEventListener('keydown', handle_key_down);
        return () => window.removeEventListener('keydown', handle_key_down);
    });

    return (
        <div class="app-shell">
            <header class="topbar">
                <div class="brand">
                    <span class="brand__mark">⇄</span>
                    <div>
                        <h1>Pipeline Config Studio</h1>
                        <p>Visual configuration generator</p>
                    </div>
                </div>

                <label class="pipeline-name">
                    <span>Pipeline name</span>
                    <input
                        value={controller.pipeline_name()}
                        onInput={(event) => controller.set_pipeline_name(event.currentTarget.value)}
                    />
                </label>

                <div class="stats" aria-label="Pipeline statistics">
                    <span class="stat">
                        <strong>{String(stats().nodes)}</strong> objects
                    </span>
                    <span class="stat">
                        <strong>{String(stats().links)}</strong> links
                    </span>
                    <span class={['stat', { 'stat--warning': stats().invalid > 0 }]}>
                        <strong>{String(stats().invalid)}</strong> invalid
                    </span>
                </div>

                <div class="topbar__actions">
                    <SettingsDialog settings={settings} schema={schemas} controller={controller} />
                    <ExportDialog controller={controller} />
                    <button
                        type="button"
                        class="button"
                        title="Reflow all objects into columns"
                        onClick={() => controller.tidy_up()}
                    >
                        Tidy up
                    </button>
                    <button type="button" class="button" onClick={() => controller.reset()}>
                        Reset
                    </button>
                </div>
            </header>

            <main class="workspace">
                <Canvas controller={controller} tool={connection_tool} settings={settings} />
                <Palette schema={schemas} />
                <Inspector controller={controller} />
                <ConnectionToolbar tool={connection_tool} />
            </main>
        </div>
    );
}
