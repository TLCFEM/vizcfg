import { For, Show } from 'solid-js';
import { TreeView, createTreeCollection } from './ark-ui';
import { object_type_registry } from '../domain/object-type';
import { write_node_drag_data } from './drag-drop';

interface PaletteNode {
    value: string;
    label: string;
    type_id?: string;
    icon?: string;
    color?: string;
    children?: PaletteNode[];
}

const categories = object_type_registry.categories();

const collection = createTreeCollection<PaletteNode>({
    nodeToValue: (node) => node.value,
    nodeToString: (node) => node.label,
    rootNode: {
        value: 'root',
        label: 'Object library',
        children: categories.map((category) => ({
            value: `category:${category.name}`,
            label: category.name,
            children: category.types.map((object_type) => ({
                value: `type:${object_type.id}`,
                label: object_type.name,
                type_id: object_type.id,
                icon: object_type.icon,
                color: object_type.color,
            })),
        })),
    },
});

const default_expanded_values = categories.map((category) => `category:${category.name}`);

interface PaletteNodeProps {
    node: PaletteNode;
    index_path: number[];
}

function PaletteTreeNode(props: PaletteNodeProps) {
    return (
        <TreeView.NodeProvider node={props.node} indexPath={props.index_path}>
            <Show
                when={props.node.children}
                fallback={
                    <TreeView.Item class="palette-item">
                        <div
                            class="palette-item__body"
                            draggable="true"
                            onDragStart={(event) => {
                                if (event.dataTransfer && props.node.type_id) {
                                    write_node_drag_data(event.dataTransfer, props.node.type_id);
                                }
                            }}
                        >
                            <span class="palette-item__icon" style={{ color: props.node.color }}>
                                {props.node.icon}
                            </span>
                            <TreeView.ItemText class="palette-item__text">
                                {props.node.label}
                            </TreeView.ItemText>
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
                                />
                            )}
                        </For>
                    </TreeView.BranchContent>
                </TreeView.Branch>
            </Show>
        </TreeView.NodeProvider>
    );
}

export default function Palette() {
    return (
        <aside class="palette floating-panel">
            <div class="palette__header">
                <div>
                    <h2>Object library</h2>
                    <p>Drag an object onto the canvas</p>
                </div>
                <span class="palette__count">{object_type_registry.palette_types().length}</span>
            </div>

            <TreeView.Root
                collection={collection}
                defaultExpandedValue={default_expanded_values}
                class="palette-tree"
            >
                <TreeView.Label class="visually-hidden">Object library</TreeView.Label>
                <TreeView.Tree class="palette-tree__tree">
                    <For each={collection.rootNode.children}>
                        {(node, index) => <PaletteTreeNode node={node} index_path={[index()]} />}
                    </For>
                </TreeView.Tree>
            </TreeView.Root>

            <div class="palette__footer">
                <span class="palette__dot" />
                Links snap to the nearest compatible objects
            </div>
        </aside>
    );
}
