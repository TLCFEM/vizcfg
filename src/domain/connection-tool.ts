import { createMemo, createSignal } from 'solid-js';
import type { Edge } from './graph';
import type { PipelineNode } from './node';
import type { PipelineController } from './pipeline';

export type ConnectionMode = 'select' | 'link' | 'unlink';

export interface ConnectionStatus {
    title: string;
    hint: string;
    tone: 'neutral' | 'pending' | 'success' | 'error';
}

export interface ConnectionTool {
    mode: () => ConnectionMode;
    pending_source: () => PipelineNode | undefined;
    selected_link: () => Edge | undefined;
    status: () => ConnectionStatus;
    set_mode: (mode: ConnectionMode) => void;
    handle_node_click: (id: string) => void;
    handle_edge_click: (edge_identifier: string) => void;
    handle_background_click: () => void;
    delete_selected_link: () => boolean;
    cancel: () => void;
    is_pending: (id: string) => boolean;
}

/**
 * Small state machine for manual link editing. It stays outside the graph
 * controller so the canvas can keep drawing plain node and edge snapshots.
 */
export function create_connection_tool(controller: PipelineController): ConnectionTool {
    const [mode, set_mode_signal] = createSignal<ConnectionMode>('select');
    const [pending_source_id, set_pending_source_id] = createSignal<string | null>(null);
    const [selected_link_id, set_selected_link_id] = createSignal<string | null>(null);
    const [notice, set_notice] = createSignal<ConnectionStatus | null>(null);

    const pending_source = createMemo(() => {
        const id = pending_source_id();
        return id ? controller.node_by_id(id) : undefined;
    });

    const selected_link = createMemo(() => {
        const id = selected_link_id();
        return id ? controller.edges().find((edge) => edge.id === id) : undefined;
    });

    const status = createMemo<ConnectionStatus>(() => {
        const current_notice = notice();
        if (current_notice) {
            return current_notice;
        }

        if (mode() === 'link') {
            const source = pending_source();
            return {
                title: 'Add link',
                hint: source
                    ? `From ${source.label} — click a compatible downstream object.`
                    : 'Click an object with an output port to start the link.',
                tone: source ? 'pending' : 'neutral',
            };
        }

        if (mode() === 'unlink') {
            return {
                title: 'Remove link',
                hint: 'Click a highlighted link in the canvas to remove it.',
                tone: 'neutral',
            };
        }

        if (selected_link()) {
            return {
                title: 'Link selected',
                hint: 'Click the × button on the link to delete it, or click the canvas to cancel.',
                tone: 'pending',
            };
        }

        return {
            title: 'Arrange',
            hint: 'Drag objects to move them. Select one to edit its properties.',
            tone: 'neutral',
        };
    });

    function set_mode(next_mode: ConnectionMode): void {
        set_mode_signal(next_mode);
        set_pending_source_id(null);
        set_selected_link_id(null);
        set_notice(null);
    }

    function handle_node_click(id: string): void {
        set_selected_link_id(null);

        if (mode() !== 'link') {
            set_notice(null);
            controller.select_node(id);
            return;
        }

        const node = controller.node_by_id(id);
        if (!node) {
            return;
        }

        const source = pending_source();
        if (!source) {
            if (!node.accepts_output) {
                set_notice({
                    title: 'Add link',
                    hint: `${node.label} has no output port. Pick another object.`,
                    tone: 'error',
                });
                return;
            }

            controller.select_node(id);
            set_pending_source_id(id);
            set_notice(null);
            return;
        }

        if (source.id === id) {
            set_pending_source_id(null);
            set_notice({
                title: 'Add link',
                hint: 'Source cleared. Pick an object with an output port.',
                tone: 'neutral',
            });
            return;
        }

        const result = controller.add_link(source.id, id);
        if (!result.ok) {
            set_notice({ title: 'Link rejected', hint: result.reason, tone: 'error' });
            return;
        }

        controller.select_node(id);
        set_pending_source_id(null);
        set_notice({
            title: 'Link added',
            hint: `${source.label} → ${node.label}. Pick another source or switch back to Arrange.`,
            tone: 'success',
        });
    }

    function handle_edge_click(edge_identifier: string): void {
        if (mode() === 'unlink') {
            set_selected_link_id(null);
            if (controller.remove_link(edge_identifier)) {
                set_notice({
                    title: 'Link removed',
                    hint: 'Click another link to remove it, or switch back to Arrange.',
                    tone: 'success',
                });
            }
            return;
        }

        if (mode() === 'select') {
            set_selected_link_id((current) =>
                current === edge_identifier ? null : edge_identifier,
            );
            set_notice(null);
        }
    }

    function delete_selected_link(): boolean {
        const id = selected_link_id();
        if (!id) {
            return false;
        }

        const removed = controller.remove_link(id);
        set_selected_link_id(null);

        if (removed) {
            set_notice({
                title: 'Link removed',
                hint: 'Click another link to select it, or click the canvas to continue.',
                tone: 'success',
            });
        }

        return removed;
    }

    function handle_background_click(): void {
        set_selected_link_id(null);
        set_notice(null);

        if (mode() === 'link') {
            set_pending_source_id(null);
            return;
        }

        controller.select_node(null);
    }

    function cancel(): void {
        set_mode('select');
    }

    function is_pending(id: string): boolean {
        return pending_source_id() === id;
    }

    return {
        mode,
        pending_source,
        selected_link,
        status,
        set_mode,
        handle_node_click,
        handle_edge_click,
        handle_background_click,
        delete_selected_link,
        cancel,
        is_pending,
    };
}
