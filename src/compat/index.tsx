import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';

interface IndexProps<T> {
    each: readonly T[];
    children: (item: () => T, index: () => number) => JSX.Element;
}

/**
 * Solid 1.x `<Index>`: items are stable accessors, the index is an accessor.
 * Solid 2 renders the same shape with `<For keyed={false}>`.
 */
export function Index<T>(props: IndexProps<T>): JSX.Element {
    return (
        <For each={props.each} keyed={false}>
            {/* eslint-disable-next-line solid/reactivity -- accessors are forwarded to Ark UI */}
            {(item, index) => props.children(item, () => index)}
        </For>
    );
}
