import { Dialog } from './ark-ui';
import { Portal } from '@solidjs/web';
import { GRID_SIZE, type CanvasSettings } from '../domain/settings';

interface SettingsDialogProps {
    settings: CanvasSettings;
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
                            Workspace behaviour for this session. Pipeline contents are not
                            affected.
                        </Dialog.Description>

                        <div class="settings-list">
                            <label class="settings-row">
                                <span class="settings-row__copy">
                                    <span class="settings-row__title">Snap to grid</span>
                                    <span class="settings-row__hint">
                                        Align dropped and dragged objects to the {GRID_SIZE}px grid.
                                    </span>
                                </span>
                                <span class="switch-field settings-row__switch">
                                    <input
                                        type="checkbox"
                                        checked={props.settings.snap_to_grid()}
                                        onChange={(event) =>
                                            props.settings.set_snap_to_grid(
                                                event.currentTarget.checked,
                                            )
                                        }
                                    />
                                    <span class="switch-field__track">
                                        <span class="switch-field__thumb" />
                                    </span>
                                </span>
                            </label>

                            <label class="settings-row">
                                <span class="settings-row__copy">
                                    <span class="settings-row__title">
                                        Horizontal / vertical links
                                    </span>
                                    <span class="settings-row__hint">
                                        Route links as right-angled segments instead of curves.
                                    </span>
                                </span>
                                <span class="switch-field settings-row__switch">
                                    <input
                                        type="checkbox"
                                        checked={props.settings.orthogonal_links()}
                                        onChange={(event) =>
                                            props.settings.set_orthogonal_links(
                                                event.currentTarget.checked,
                                            )
                                        }
                                    />
                                    <span class="switch-field__track">
                                        <span class="switch-field__thumb" />
                                    </span>
                                </span>
                            </label>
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
