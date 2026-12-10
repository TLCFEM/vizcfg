import { For, Show } from 'solid-js';
import type { ConnectionMode, ConnectionTool } from '../domain/connection-tool';

interface ConnectionToolbarProps {
    tool: ConnectionTool;
}

const CONNECTION_MODES: ReadonlyArray<{ mode: ConnectionMode; label: string; icon: string }> = [
    { mode: 'select', label: 'Arrange', icon: '↕' },
    { mode: 'link', label: 'Link', icon: '↗' },
    { mode: 'unlink', label: 'Unlink', icon: '⊘' },
];

export default function ConnectionToolbar(props: ConnectionToolbarProps) {
    return (
        <div class="connection-toolbar floating-panel" role="toolbar" aria-label="Connection tools">
            <div class="connection-toolbar__modes">
                <For each={CONNECTION_MODES}>
                    {(item) => (
                        <button
                            type="button"
                            class={[
                                'toolbar-mode',
                                { 'is-active': props.tool.mode() === item.mode },
                            ]}
                            aria-pressed={props.tool.mode() === item.mode ? 'true' : 'false'}
                            onClick={() => props.tool.set_mode(item.mode)}
                        >
                            <span class="toolbar-mode__icon" aria-hidden="true">
                                {item.icon}
                            </span>
                            {item.label}
                        </button>
                    )}
                </For>
            </div>

            <div class="connection-toolbar__divider" />

            <div class="connection-toolbar__status" data-tone={props.tool.status().tone}>
                <strong>{props.tool.status().title}</strong>
                <span>{props.tool.status().hint}</span>
            </div>

            <Show when={props.tool.mode() !== 'select'}>
                <button
                    type="button"
                    class="connection-toolbar__done"
                    title="Return to arrange mode (Esc)"
                    onClick={() => props.tool.cancel()}
                >
                    Done
                </button>
            </Show>
        </div>
    );
}
