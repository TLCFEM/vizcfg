/**
 * Find a button by its trimmed text content. Tests use visible labels rather
 * than implementation-specific selectors so the assertions stay close to what
 * a user sees.
 */
export function find_button(container: ParentNode, label: string): HTMLButtonElement | undefined {
    return [...container.querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => button.textContent?.trim() === label,
    );
}

export function require_button(container: ParentNode, label: string): HTMLButtonElement {
    const button = find_button(container, label);
    if (!button) {
        throw new Error(`No button labelled ${label}.`);
    }
    return button;
}
