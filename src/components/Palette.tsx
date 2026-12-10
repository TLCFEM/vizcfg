import { For, Show, createMemo, createSignal, onCleanup } from 'solid-js';
import { TreeView, createTreeCollection } from './ark-ui';
import { object_type_registry, type ObjectTypeRegistry } from '../domain/object-type';
import type { SchemaController } from '../domain/schema';
import type { ConnectionAffinity, PipelineController } from '../domain/pipeline';
import { create_palette_drag, type PaletteDragPayload } from './drag-drop';

interface PaletteNode {
    value: string;
    label: string;
    type_id?: string;
    icon?: string;
    color?: string;
    slots?: string;
    slot_summary?: string;
    multi?: boolean;
    children?: PaletteNode[];
}

interface PaletteProps {
    /** Active schema controller. Defaults to the checked-in registry for tests. */
    schema?: SchemaController;
    /** Supplies the current selection so compatible types can be highlighted. */
    controller?: PipelineController;
}

interface PaletteNodeProps {
    node: PaletteNode;
    index_path: number[];
    on_drag_start: (payload: PaletteDragPayload, event: PointerEvent | MouseEvent) => void;
    affinity_for?: (type_id: string) => ConnectionAffinity | undefined;
}

type AffinityState = 'input' | 'output' | 'both' | 'unavailable';

function node_drag_payload(node: PaletteNode): PaletteDragPayload | null {
    if (!node.type_id) {
        return null;
    }

    return {
        type_id: node.type_id,
        label: node.label,
        icon: node.icon ?? '',
        color: node.color ?? '',
        slots: node.slots ?? '',
        multi: Boolean(node.multi),
    };
}

function affinity_state(affinity: ConnectionAffinity | undefined): AffinityState | undefined {
    if (!affinity) {
        return undefined;
    }
    if (affinity.input && affinity.output) {
        return 'both';
    }
    if (affinity.input) {
        return 'input';
    }
    if (affinity.output) {
        return 'output';
    }
    return 'unavailable';
}

function affinity_label(state: AffinityState | undefined): string | undefined {
    switch (state) {
        case 'input':
            return 'Can feed the selected object.';
        case 'output':
            return 'The selected object can feed this type.';
        case 'both':
            return 'Can connect to the selected object in either direction.';
        case 'unavailable':
            return 'Cannot connect to the selected object.';
        default:
            return undefined;
    }
}

function PaletteTreeNode(props: PaletteNodeProps) {
    const affinity = () =>
        props.node.type_id ? props.affinity_for?.(props.node.type_id) : undefined;
    const state = () => affinity_state(affinity());
    const label = () => affinity_label(state());
    const title = () =>
        label() ? `${props.node.slot_summary} · ${label()}` : props.node.slot_summary;

    return (
        <TreeView.NodeProvider node={props.node} indexPath={props.index_path}>
            <Show
                when={props.node.children}
                fallback={
                    <TreeView.Item class="palette-item">
                        <div
                            class={[
                                'palette-item__body',
                                {
                                    'palette-item__body--multi': props.node.multi,
                                    'palette-item__body--input': state() === 'input',
                                    'palette-item__body--output': state() === 'output',
                                    'palette-item__body--both': state() === 'both',
                                    'palette-item__body--unavailable': state() === 'unavailable',
                                },
                            ]}
                            data-affinity={state()}
                            title={title()}
                            draggable="false"
                            onDragStart={(event) => event.preventDefault()}
                            onPointerDown={(event) => {
                                const payload = node_drag_payload(props.node);
                                if (payload) {
                                    props.on_drag_start(payload, event);
                                }
                            }}
                            onMouseDown={(event) => {
                                // Pointer browsers also emit mousedown for the
                                // same press; the drag controller dedupes it.
                                const payload = node_drag_payload(props.node);
                                if (payload) {
                                    props.on_drag_start(payload, event);
                                }
                            }}
                        >
                            <span class="palette-item__icon" style={{ color: props.node.color }}>
                                {props.node.icon}
                            </span>
                            <TreeView.ItemText class="palette-item__text">
                                {props.node.label}
                            </TreeView.ItemText>
                            <span
                                class={['palette-item__slots', { 'is-multi': props.node.multi }]}
                                title={props.node.slot_summary}
                            >
                                {props.node.slots}
                            </span>
                            <span class="palette-item__grip" aria-hidden="true">
                                ⠿
                            </span>
                            <Show when={label()}>
                                <span class="visually-hidden">{label()}</span>
                            </Show>
                        </div>
                    </TreeView.Item>
                }
            >
                <TreeView.Branch class="palette-branch">
                    <TreeView.BranchControl class="palette-branch__control">
                        <TreeView.BranchIndicator class="palette-branch__indicator">
                            ▸
                        </TreeView.BranchIndicator>
                        <TreeView.BranchText class="palette-branch__text">
                            {props.node.label}
                        </TreeView.BranchText>
                    </TreeView.BranchControl>
                    <TreeView.BranchContent class="palette-branch__content">
                        <TreeView.BranchIndentGuide class="palette-branch__guide" />
                        <For each={props.node.children}>
                            {(child, index) => (
                                <PaletteTreeNode
                                    node={child}
                                    index_path={[...props.index_path, index()]}
                                    on_drag_start={props.on_drag_start}
                                    affinity_for={props.affinity_for}
                                />
                            )}
                        </For>
                    </TreeView.BranchContent>
                </TreeView.Branch>
            </Show>
        </TreeView.NodeProvider>
    );
}

type PaletteGroups = ReturnType<ObjectTypeRegistry['role_groups']>;

function PaletteLibrary(props: {
    groups: PaletteGroups;
    affinity_for?: (type_id: string) => ConnectionAffinity | undefined;
}) {
    const groups = createMemo(() => props.groups);
    const drag = create_palette_drag();
    onCleanup(() => drag.cancel());
    const collection = createMemo(() =>
        createTreeCollection<PaletteNode>({
            nodeToValue: (node) => node.value,
            nodeToString: (node) => node.label,
            rootNode: {
                value: 'root',
                label: 'Object library',
                children: groups().map((group) => ({
                    value: `role:${group.role}`,
                    label: group.label,
                    children: group.types.map((object_type) => ({
                        value: `type:${object_type.id}`,
                        label: object_type.name,
                        type_id: object_type.id,
                        icon: object_type.icon,
                        color: object_type.color,
                        slots: object_type.slot_badge,
                        slot_summary: object_type.slot_summary,
                        multi: object_type.is_multi_slot,
                    })),
                })),
            },
        }),
    );
    const default_expanded_values = createMemo(() => groups().map((group) => `role:${group.role}`));

    return (
        <TreeView.Root
            collection={collection()}
            defaultExpandedValue={default_expanded_values()}
            class="palette-tree"
        >
            <TreeView.Label class="visually-hidden">Object library</TreeView.Label>
            <TreeView.Tree class="palette-tree__tree">
                <For each={collection().rootNode.children}>
                    {(node, index) => (
                        <PaletteTreeNode
                            node={node}
                            index_path={[index()]}
                            on_drag_start={drag.start}
                            affinity_for={props.affinity_for}
                        />
                    )}
                </For>
            </TreeView.Tree>
        </TreeView.Root>
    );
}

export default function Palette(props: PaletteProps) {
    const registry = () => props.schema?.registry() ?? object_type_registry;
    const [folded, set_folded] = createSignal(false);
    const toggle_label = () => (folded() ? 'Expand object library' : 'Collapse object library');
    const selected_node = () => props.controller?.selected_node();
    const affinity_for = (type_id: string): ConnectionAffinity | undefined =>
        selected_node() ? props.controller?.connection_affinity(type_id) : undefined;

    return (
        <aside
            class={['palette', 'floating-panel', { 'palette--folded': folded() }]}
            aria-label="Object library panel"
        >
            <div class="palette__header">
                <div>
                    <h2>Object library</h2>
                    <p>{registry().schema_name}</p>
                </div>
                <div class="palette__header-actions">
                    <span class="palette__count">{registry().palette_types().length}</span>
                    <button
                        type="button"
                        class="palette__fold"
                        title={toggle_label()}
                        aria-label={toggle_label()}
                        aria-expanded={folded() ? 'false' : 'true'}
                        onClick={() => set_folded((current) => !current)}
                    >
                        <span aria-hidden="true">{folded() ? '⌄' : '⌃'}</span>
                    </button>
                </div>
            </div>

            <Show when={!folded()}>
                {/* Remount the tree when an upload swaps the registry. */}
                <Show when={registry()} keyed>
                    {(active_registry) => (
                        <PaletteLibrary
                            groups={active_registry.role_groups()}
                            affinity_for={affinity_for}
                        />
                    )}
                </Show>

                <div
                    class={[
                        'palette__footer',
                        { 'palette__footer--legend': Boolean(selected_node()) },
                    ]}
                >
                    <Show
                        when={selected_node()}
                        fallback={
                            <>
                                <span class="palette__dot" />
                                Links snap to the nearest object with a free slot
                            </>
                        }
                    >
                        <span class="palette__legend">
                            <span class="palette__dot palette__dot--input" />
                            Feeds selection
                        </span>
                        <span class="palette__legend">
                            <span class="palette__dot palette__dot--output" />
                            Selection feeds
                        </span>
                    </Show>
                </div>
            </Show>
        </aside>
    );
}
