import { For, Show, createUniqueId } from 'solid-js';
import { truncate_parameter_value, type PipelineNode, type NodePosition } from '../domain/node';
import type { ObjectType, PropertyIssue } from '../domain/object-type';
import { endpoint_slot_count, port_slot } from '../domain/graph';
import { pluralize } from '../domain/format';

interface NodeCardProps {
    node: () => PipelineNode;
    input_links: number;
    output_links: number;
    issues: PropertyIssue[];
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
}

export default function NodeCard(props: NodeCardProps) {
    let drag_state: DragState | null = null;

    const node = () => props.node();
    const object_type = (): ObjectType => node().object_type;
    const is_builtin = (): boolean => node().is_builtin;
    const position = (): NodePosition => node().position;

    function handle_pointer_down(event: PointerEvent): void {
        const current_node = node();
        if (!props.drag_enabled || current_node.is_builtin) {
            return;
        }

        const target = event.target as HTMLElement;
        if (target.closest('button')) {
            return;
        }

        const pointer = props.to_content_point(event.clientX, event.clientY);
        drag_state = {
            pointer_id: event.pointerId,
            offset_x: pointer.x - current_node.position.x,
            offset_y: pointer.y - current_node.position.y,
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

        // The canvas is unbounded: objects can be dragged past the current
        // viewport and reached again by panning.
        props.on_move(node().id, {
            x: Math.round(pointer.x - drag_state.offset_x),
            y: Math.round(pointer.y - drag_state.offset_y),
        });
    }

    function handle_pointer_end(event: PointerEvent): void {
        if (!drag_state || event.pointerId !== drag_state.pointer_id) {
            return;
        }

        const target = event.currentTarget as HTMLElement;
        if (target.hasPointerCapture(event.pointerId)) {
            target.releasePointerCapture(event.pointerId);
        }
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

    const issues = () => props.issues;
    const on_cycle = () => issues().some((issue) => issue.key === 'cycle');
    const issue_label = () => (on_cycle() ? 'Cycle detected' : pluralize(issues().length, 'issue'));
    const issue_popover_id = createUniqueId();
    const parameters = () => node().parameters;
    const input_slots = () => endpoint_slot_count(props.input_links, object_type().max_inputs);
    const output_slots = () => endpoint_slot_count(props.output_links, object_type().max_outputs);
    const slot_positions = (count: number, linked: number) =>
        Array.from({ length: count }, (_, index) => ({
            slot: port_slot(index, count),
            empty: index >= linked,
        }));

    return (
        <div
            class={[
                'node-card',
                {
                    'node-card--endpoint': is_builtin(),
                    'node-card--multi': object_type().is_multi_slot,
                    'is-selected': props.selected,
                    'is-link-source': props.link_source,
                    'is-invalid': issues().length > 0,
                },
            ]}
            style={{
                left: `${position().x}px`,
                top: `${position().y}px`,
                height: `${node().card_height}px`,
                '--node-accent': object_type().color,
            }}
            onClick={handle_select}
        >
            <div class="node-card__accent" />
            <div
                class="node-card__header"
                onPointerDown={handle_pointer_down}
                onPointerMove={handle_pointer_move}
                onPointerUp={handle_pointer_end}
                onPointerCancel={handle_pointer_end}
            >
                <span class="node-card__icon">{object_type().icon}</span>
                <div class="node-card__titles">
                    <span class="node-card__label">{node().label}</span>
                    <div class="node-card__meta">
                        <span class="node-card__type">{object_type().name}</span>
                        <span
                            class={[
                                'node-card__slots',
                                { 'is-multi': object_type().is_multi_slot },
                            ]}
                            title={object_type().slot_summary}
                        >
                            {object_type().slot_badge}
                        </span>
                    </div>
                </div>
                <Show when={!is_builtin() && props.can_delete}>
                    <button
                        type="button"
                        class="node-card__delete"
                        title="Delete object"
                        aria-label={`Delete ${node().label}`}
                        onClick={handle_delete}
                    >
                        ×
                    </button>
                </Show>
            </div>
            <Show
                when={parameters().length > 0}
                fallback={<div class="node-card__summary">No properties</div>}
            >
                <div class="node-card__params" onWheel={(event) => event.stopPropagation()}>
                    <For each={parameters()}>
                        {(parameter) => (
                            <span
                                class="node-card__param"
                                title={`${parameter.label}: ${parameter.value}`}
                            >
                                <span class="node-card__param-key">{parameter.key}</span>
                                <span class="node-card__param-value">
                                    {truncate_parameter_value(parameter.value)}
                                </span>
                            </span>
                        )}
                    </For>
                </div>
            </Show>
            {/* The row is always rendered so adding an issue never changes the
             * card height; the chip itself only appears when there is one. */}
            <div class="node-card__issue">
                <Show when={issues().length > 0}>
                    <div
                        class="node-card__warning"
                        tabindex="0"
                        aria-describedby={issue_popover_id}
                    >
                        {issue_label()}
                    </div>
                    <div class="node-card__issue-popover" id={issue_popover_id} role="tooltip">
                        <span class="node-card__issue-heading">{issue_label()}</span>
                        <For each={issues()}>
                            {(issue) => (
                                <span class="node-card__issue-message">{issue.message}</span>
                            )}
                        </For>
                    </div>
                </Show>
            </div>
            <Show when={input_slots() > 0}>
                <For each={slot_positions(input_slots(), props.input_links)}>
                    {(entry) => (
                        <span
                            class={['port', 'port--input', { 'port--empty': entry.empty }]}
                            style={{ top: `${entry.slot * 100}%` }}
                            title={entry.empty ? 'Available input slot' : 'Input link'}
                        />
                    )}
                </For>
            </Show>
            <Show when={output_slots() > 0}>
                <For each={slot_positions(output_slots(), props.output_links)}>
                    {(entry) => (
                        <span
                            class={['port', 'port--output', { 'port--empty': entry.empty }]}
                            style={{ top: `${entry.slot * 100}%` }}
                            title={entry.empty ? 'Available output slot' : 'Output link'}
                        />
                    )}
                </For>
            </Show>
        </div>
    );
}
