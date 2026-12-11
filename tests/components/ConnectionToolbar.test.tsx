import { afterEach, describe, expect, it } from 'vitest';
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import ConnectionToolbar from '../../src/components/ConnectionToolbar';
import { create_connection_tool, type ConnectionMode } from '../../src/domain/connection-tool';
import { create_pipeline_controller } from '../../src/domain/pipeline';
import { require_button } from '../support/dom';

const disposers: Array<() => void> = [];

function mount() {
    const controller = create_pipeline_controller();
    const tool = create_connection_tool(controller);
    const container = document.createElement('div');
    document.body.append(container);
    disposers.push(render(() => <ConnectionToolbar tool={tool} />, container));
    flush();

    return { container, controller, tool };
}

function mode_button(container: HTMLElement, label: string): HTMLButtonElement {
    const button = require_button(container, label);
    return button;
}

afterEach(() => {
    for (const dispose of disposers.splice(0)) {
        dispose();
    }
    document.body.innerHTML = '';
});

describe('ConnectionToolbar', () => {
    it('renders the three connection modes as a toolbar', () => {
        const { container } = mount();
        const toolbar = container.querySelector('[role="toolbar"]');

        expect(toolbar).not.toBeNull();
        expect(toolbar?.getAttribute('aria-label')).toBe('Connection tools');
        expect(
            [...container.querySelectorAll('.toolbar-mode')].map((button) =>
                button.textContent?.trim(),
            ),
        ).toEqual(['↕Arrange', '↗Link', '⊘Unlink']);
    });

    it('marks Arrange as active initially', () => {
        const { container, tool } = mount();

        expect(tool.mode()).toBe('select');
        expect(mode_button(container, '↕Arrange').getAttribute('aria-pressed')).toBe('true');
        expect(mode_button(container, '↗Link').getAttribute('aria-pressed')).toBe('false');
        expect(mode_button(container, '⊘Unlink').getAttribute('aria-pressed')).toBe('false');
        expect(mode_button(container, '↕Arrange').classList.contains('is-active')).toBe(true);
    });

    it.each<[string, ConnectionMode]>([
        ['↗Link', 'link'],
        ['⊘Unlink', 'unlink'],
        ['↕Arrange', 'select'],
    ])('switches to %s when clicked', (label, mode) => {
        const { container, tool } = mount();

        mode_button(container, label).click();
        flush();

        expect(tool.mode()).toBe(mode);
        expect(mode_button(container, label).getAttribute('aria-pressed')).toBe('true');
        expect(
            [...container.querySelectorAll('.toolbar-mode')].filter(
                (button) => button.getAttribute('aria-pressed') === 'true',
            ),
        ).toHaveLength(1);
    });

    it('shows the arrange status with a neutral tone', () => {
        const { container } = mount();
        const status = container.querySelector<HTMLElement>('.connection-toolbar__status')!;

        expect(status.dataset.tone).toBe('neutral');
        expect(status.textContent).toContain('Arrange');
        expect(status.textContent).toContain('Drag objects to move them.');
    });

    it('shows the link instructions and updates the tone with a pending source', () => {
        const { container, controller, tool } = mount();
        const node = controller.add_node('map', { x: 0, y: 0 })!;
        flush();

        tool.set_mode('link');
        flush();
        expect(container.textContent).toContain('Click an object with an output port');

        tool.handle_node_click(node.id);
        flush();

        const status = container.querySelector<HTMLElement>('.connection-toolbar__status')!;
        expect(status.dataset.tone).toBe('pending');
        expect(status.textContent).toContain(`From ${node.label}`);
    });

    it('shows the unlink instructions', () => {
        const { container, tool } = mount();

        tool.set_mode('unlink');
        flush();

        expect(container.textContent).toContain('Remove link');
        expect(container.textContent).toContain('Click a highlighted link');
    });

    it('clears the pending source when the same object is clicked twice', () => {
        const { container, controller, tool } = mount();
        const left = controller.add_node('map', { x: 0, y: 0 })!;
        flush();
        tool.set_mode('link');
        flush();
        tool.handle_node_click(left.id);
        flush();
        tool.handle_node_click(left.id);
        flush();

        const status = container.querySelector<HTMLElement>('.connection-toolbar__status')!;
        expect(status.dataset.tone).toBe('neutral');
        expect(status.textContent).toContain('Source cleared');
    });

    it('reports a rejected link with an error tone', () => {
        const { container, controller, tool } = mount();
        const left = controller.add_node('map', { x: 0, y: 0 })!;
        flush();
        // A source has no input port, so it cannot be a link target.
        const source = controller.add_node('http-source', { x: 400, y: 0 })!;
        flush();
        const links_before = controller.edges().length;
        tool.set_mode('link');
        flush();
        tool.handle_node_click(left.id);
        flush();
        tool.handle_node_click(source.id);
        flush();

        const status = container.querySelector<HTMLElement>('.connection-toolbar__status')!;
        expect(status.dataset.tone).toBe('error');
        expect(status.textContent).toContain('Link rejected');
        expect(controller.edges()).toHaveLength(links_before);
    });

    it('explains when the picked object has no output port', () => {
        const { container, controller, tool } = mount();
        const sink = controller.add_node('console-sink', { x: 0, y: 0 })!;
        flush();
        tool.set_mode('link');
        flush();
        tool.handle_node_click(sink.id);
        flush();

        const status = container.querySelector<HTMLElement>('.connection-toolbar__status')!;
        expect(status.dataset.tone).toBe('error');
        expect(status.textContent).toContain('has no output port');
    });

    it('shows a success notice after a link is added', () => {
        const { container, controller, tool } = mount();
        const left = controller.add_node('map', { x: 0, y: 0 })!;
        flush();
        const right = controller.add_node('map', { x: 900, y: 0 })!;
        flush();
        expect(controller.edges()).toHaveLength(0);
        tool.set_mode('link');
        flush();
        tool.handle_node_click(left.id);
        flush();
        tool.handle_node_click(right.id);
        flush();

        const status = container.querySelector<HTMLElement>('.connection-toolbar__status')!;
        expect(status.textContent).toContain('Link added');
        expect(status.dataset.tone).toBe('success');
        expect(controller.edges()).toHaveLength(1);
    });

    it('only shows the Done button outside arrange mode', () => {
        const { container, tool } = mount();

        expect(container.textContent).not.toContain('Done');

        tool.set_mode('link');
        flush();
        expect(require_button(container, 'Done')).toBeDefined();

        tool.set_mode('unlink');
        flush();
        expect(require_button(container, 'Done')).toBeDefined();
    });

    it('returns to arrange mode when Done is clicked', () => {
        const { container, tool } = mount();
        tool.set_mode('link');
        flush();

        require_button(container, 'Done').click();
        flush();

        expect(tool.mode()).toBe('select');
        expect(container.textContent).not.toContain('Done');
        expect(mode_button(container, '↕Arrange').getAttribute('aria-pressed')).toBe('true');
    });
});
