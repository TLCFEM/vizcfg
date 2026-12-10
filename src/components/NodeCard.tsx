import { Show } from 'solid-js';
import type { PipelineNode, NodePosition } from '../domain/node';

interface NodeCardProps {
    node: () => PipelineNode;
    selected: boolean;
    drag_enabled: boolean;
    link_source: boolean;
    can_delete: boolean;
    to_content_point: (client_x: number, client_y: number) => NodePosition;
    on_select: (id: string) => void;
    on_move: (id: string, position: NodePosition) => void;
    on_delete: (id: string) => void;
}

interface DragState {
    pointer_id: number;
    offset_x: number;
    offset_y: number;
    canvas: HTMLElement;
}

export default function NodeCard(props: NodeCardProps) {
    let card_ref: HTMLDivElement | undefined;
    let drag_state: DragState | null = null;

    const node = () => props.node();

    function handle_pointer_down(event: PointerEvent): void {
        const current_node = node();
        if (!props.drag_enabled || current_node.is_builtin) {
            return;
        }

        const target = event.target as HTMLElement;
        if (target.closest('button')) {
            return;
        }

        const canvas = card_ref?.closest('.canvas-surface') as HTMLElement | null;
        if (!canvas || !card_ref) {
            return;
        }

        const pointer = props.to_content_point(event.clientX, event.clientY);
        drag_state = {
            pointer_id: event.pointerId,
            offset_x: pointer.x - current_node.position.x,
            offset_y: pointer.y - current_node.position.y,
            canvas,
        };

        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
        props.on_select(current_node.id);
        event.preventDefault();
    }

    function handle_pointer_move(event: PointerEvent): void {
        if (!drag_state || event.pointerId !== drag_state.pointer_id) {
            return;
        }

        const pointer = props.to_content_point(event.clientX, event.clientY);
        const max_x = Math.max(8, drag_state.canvas.clientWidth - 236);
        const max_y = Math.max(8, drag_state.canvas.clientHeight - 116);

        props.on_move(node().id, {
            x: Math.min(max_x, Math.max(8, pointer.x - drag_state.offset_x)),
            y: Math.min(max_y, Math.max(8, pointer.y - drag_state.offset_y)),
        });
    }

    function handle_pointer_up(event: PointerEvent): void {
        if (!drag_state || event.pointerId !== drag_state.pointer_id) {
            return;
        }
        (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
        drag_state = null;
    }

    function handle_select(event: MouseEvent): void {
        event.stopPropagation();
        props.on_select(node().id);
    }

    function handle_delete(event: MouseEvent): void {
        event.stopPropagation();
        props.on_delete(node().id);
    }

    const issues = () => node().issues;

    return (
        <div
            ref={card_ref}
            class={[
                'node-card',
                {
                    'node-card--endpoint': node().is_builtin,
                    'is-selected': props.selected,
                    'is-link-source': props.link_source,
                    'is-invalid': !node().is_valid,
                },
            ]}
            style={{
                left: `${node().position.x}px`,
                top: `${node().position.y}px`,
                '--node-accent': node().object_type.color,
            }}
            onClick={handle_select}
        >
            <div class="node-card__accent" />
            <div
                class="node-card__header"
                onPointerDown={handle_pointer_down}
                onPointerMove={handle_pointer_move}
                onPointerUp={handle_pointer_up}
            >
                <span class="node-card__icon">{node().object_type.icon}</span>
                <div class="node-card__titles">
                    <span class="node-card__label">{node().label}</span>
                    <span class="node-card__type">{node().object_type.name}</span>
                </div>
                <Show when={!node().is_builtin && props.can_delete}>
                    <button
                        type="button"
                        class="node-card__delete"
                        title="Delete object"
                        onClick={handle_delete}
                    >
                        ×
                    </button>
                </Show>
            </div>
            <div class="node-card__summary">{node().summary || 'No properties'}</div>
            <Show when={issues().length > 0}>
                <div class="node-card__warning">{issues().length} property issue</div>
            </Show>
            <Show when={node().accepts_input}>
                <span class="port port--input" title="Input" />
            </Show>
            <Show when={node().accepts_output}>
                <span class="port port--output" title="Output" />
            </Show>
        </div>
    );
}
