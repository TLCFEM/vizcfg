import type { JSX } from '@solidjs/web';
import { Dialog as ArkDialog } from '@ark-ui/solid/dialog';
import { TreeView as ArkTreeView } from '@ark-ui/solid/tree-view';

interface LooseComponent {
    (props: Record<string, unknown>): JSX.Element;
}

interface LooseNamespace {
    [component: string]: LooseComponent;
}

/**
 * Ark UI 5 publishes Solid 1.x prop types (they omit `children` and native
 * attributes). The runtime component is correct; these casts keep the first
 * draft focused on the layout instead of vendor type workarounds.
 */
export const Dialog = ArkDialog as unknown as LooseNamespace;
export const TreeView = ArkTreeView as unknown as LooseNamespace;

export { createTreeCollection } from '@ark-ui/solid/tree-view';
