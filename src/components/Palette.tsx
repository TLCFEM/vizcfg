import { For, Show, createMemo, createSignal, onCleanup } from 'solid-js';
import { TreeView, createTreeCollection } from './ark-ui';
import { object_type_registry, type ObjectTypeRegistry } from '../domain/object-type';
import type { SchemaController } from '../domain/schema';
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
}

interface PaletteNodeProps {
    node: PaletteNode;
    index_path: number[];
    on_drag_start: (
        payload: PaletteDragPayload,
        event: PointerEvent | MouseEvent,
        pointer_id?: number,
    ) => void;
}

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

function has_pointer_events(): boolean {
    return typeof window !== 'undefined' && 'PointerEvent' in window;
}

function PaletteTreeNode(props: PaletteNodeProps) {
    return (
        <TreeView.NodeProvider node={props.node} indexPath={props.index_path}>
            <Show
                when={props.node.children}
                fallback={
                    <TreeView.Item class="palette-item">
                        <div
                            class={[
                                'palette-item__body',
                                { 'palette-item__body--multi': props.node.multi },
                            ]}
                            title={props.node.slot_summary}
                            onPointerDown={(event) => {
                                const payload = node_drag_payload(props.node);
                                if (payload) {
                                    props.on_drag_start(payload, event, event.pointerId);
                                }
                            }}
                            onMouseDown={(event) => {
                                // Browsers without PointerEvent never fire the
                                // handler above, so keep a mouse fallback.
                                if (has_pointer_events()) {
                                    return;
                                }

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

function PaletteLibrary(props: { groups: PaletteGroups }) {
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
                    {(active_registry) => <PaletteLibrary groups={active_registry.role_groups()} />}
                </Show>

                <div class="palette__footer">
                    <span class="palette__dot" />
                    Links snap to the nearest object with a free slot
                </div>
            </Show>
        </aside>
    );
}
