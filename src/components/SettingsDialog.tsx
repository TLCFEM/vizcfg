import { For } from 'solid-js';
import { Dialog } from './ark-ui';
import { Portal } from '@solidjs/web';
import { GRID_SIZE, THEME_OPTIONS, type CanvasSettings } from '../domain/settings';

interface SettingsDialogProps {
    settings: CanvasSettings;
}

interface SettingsToggleProps {
    title: string;
    hint: string;
    checked: boolean;
    on_change: (checked: boolean) => void;
}

function SettingsToggle(props: SettingsToggleProps) {
    return (
        <label class="settings-row">
            <span class="settings-row__copy">
                <span class="settings-row__title">{props.title}</span>
                <span class="settings-row__hint">{props.hint}</span>
            </span>
            <span class="switch-field settings-row__switch">
                <input
                    type="checkbox"
                    checked={props.checked}
                    onChange={(event) => props.on_change(event.currentTarget.checked)}
                />
                <span class="switch-field__track">
                    <span class="switch-field__thumb" />
                </span>
            </span>
        </label>
    );
}

export default function SettingsDialog(props: SettingsDialogProps) {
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
                            Workspace behaviour and canvas preferences.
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

                            <SettingsToggle
                                title="Snap to grid"
                                hint={`Align dropped and dragged objects to the ${GRID_SIZE}px grid.`}
                                checked={props.settings.snap_to_grid()}
                                on_change={props.settings.set_snap_to_grid}
                            />

                            <SettingsToggle
                                title="Horizontal / vertical links"
                                hint="Route links as right-angled segments instead of curves."
                                checked={props.settings.orthogonal_links()}
                                on_change={props.settings.set_orthogonal_links}
                            />

                            <SettingsToggle
                                title="Acyclic graph only"
                                hint="Reject links that would create a loop and highlight any existing loop on the canvas."
                                checked={props.settings.acyclic_required()}
                                on_change={props.settings.set_acyclic_required}
                            />

                            <SettingsToggle
                                title="Animate data flow"
                                hint="Move a pulse along every link from its output slot to its input slot."
                                checked={props.settings.animate_flow()}
                                on_change={props.settings.set_animate_flow}
                            />
                        </div>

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
