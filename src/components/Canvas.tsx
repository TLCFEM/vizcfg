import { For, Show, createSignal, onSettled } from 'solid-js';
import type { PipelineController } from '../domain/pipeline';
import type { ConnectionTool } from '../domain/connection-tool';
import { edge_path, input_port, output_port } from '../domain/graph';
import NodeCard from './NodeCard';
import { read_node_drag_data } from './drag-drop';

interface CanvasProps {
    controller: PipelineController;
    tool: ConnectionTool;
}

export default function Canvas(props: CanvasProps) {
    let surface_ref: HTMLDivElement | undefined;
    const [drop_active, set_drop_active] = createSignal(false);

    onSettled(() => {
        if (!surface_ref) {
            return;
        }

        const update_size = () => {
            props.controller.update_canvas_size({
                width: surface_ref?.clientWidth ?? 0,
                height: surface_ref?.clientHeight ?? 0,
            });
        };

        update_size();
        const observer = new ResizeObserver(update_size);
        observer.observe(surface_ref);

        return () => observer.disconnect();
    });

    function handle_drag_over(event: DragEvent): void {
        event.preventDefault();
        if (event.dataTransfer) {
            event.dataTransfer.dropEffect = 'copy';
        }
        set_drop_active(true);
    }

    function handle_drag_leave(event: DragEvent): void {
        if (event.target === event.currentTarget) {
            set_drop_active(false);
        }
    }

    function handle_drop(event: DragEvent): void {
        event.preventDefault();
        set_drop_active(false);

        if (!surface_ref || !event.dataTransfer) {
            return;
        }

        const type_id = read_node_drag_data(event.dataTransfer);
        if (!type_id) {
            return;
        }

        props.tool.cancel();

        const rect = surface_ref.getBoundingClientRect();
        props.controller.add_node(type_id, {
            x: event.clientX - rect.left,
            y: event.clientY - rect.top,
        });
    }

    function handle_background_click(event: MouseEvent): void {
        if (event.target === event.currentTarget) {
            props.tool.handle_background_click();
        }
    }

    return (
        <div
            ref={surface_ref}
            class={[
                'canvas-surface',
                {
                    'is-drop-target': drop_active(),
                    'is-linking': props.tool.mode() === 'link',
                    'is-unlinking': props.tool.mode() === 'unlink',
                },
            ]}
            onDragOver={handle_drag_over}
            onDragLeave={handle_drag_leave}
            onDrop={handle_drop}
            onClick={handle_background_click}
        >
            <svg
                class={['canvas-links', { 'is-unlinking': props.tool.mode() === 'unlink' }]}
                aria-hidden="true"
            >
                <defs>
                    <marker
                        id="pipeline-arrow"
                        markerWidth="8"
                        markerHeight="8"
                        refX="6"
                        refY="4"
                        orient="auto"
                    >
                        <path d="M 0 0 L 8 4 L 0 8 z" fill="currentColor" />
                    </marker>
                </defs>
                <For each={props.controller.edges()}>
                    {(edge) => {
                        const from_node = () => props.controller.node_by_id(edge.from);
                        const to_node = () => props.controller.node_by_id(edge.to);

                        return (
                            <Show when={from_node() && to_node()}>
                                <path
                                    class="canvas-link"
                                    d={edge_path(output_port(from_node()!), input_port(to_node()!))}
                                    marker-end="url(#pipeline-arrow)"
                                    onClick={() => props.tool.handle_edge_click(edge.id)}
                                />
                            </Show>
                        );
                    }}
                </For>
            </svg>

            <For each={props.controller.nodes()} keyed={false}>
                {(node) => (
                    <NodeCard
                        node={node}
                        selected={props.controller.selected_id() === node().id}
                        drag_enabled={props.tool.mode() === 'select'}
                        link_source={props.tool.is_pending(node().id)}
                        can_delete={props.tool.mode() === 'select'}
                        on_select={props.tool.handle_node_click}
                        on_move={props.controller.move_node}
                        on_delete={props.controller.delete_node}
                    />
                )}
            </For>

            <Show when={props.controller.stats().nodes === 0}>
                <div class="canvas-hint">
                    <span class="canvas-hint__icon">＋</span>
                    <strong>Drag an object from the library</strong>
                    <span>The first object is wired between Source and Sink automatically.</span>
                </div>
            </Show>

            <Show when={drop_active()}>
                <div class="canvas-drop-overlay">
                    <span>Release to place object</span>
                </div>
            </Show>
        </div>
    );
}
