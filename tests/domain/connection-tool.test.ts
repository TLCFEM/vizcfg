import { describe, expect, it } from 'vitest';
import { flush } from 'solid-js';
import { create_connection_tool } from '../../src/domain/connection-tool';
import { create_pipeline_controller } from '../../src/domain/pipeline';
import { object_type_registry } from '../../src/domain/object-type';

function setup() {
    const controller = create_pipeline_controller(object_type_registry);
    const source = controller.add_node('http-source', { x: 0, y: 0 })!;
    flush();
    const map = controller.add_node('map', { x: 2000, y: 0 })!;
    flush();
    const sink = controller.add_node('console-sink', { x: 4000, y: 0 })!;
    flush();

    // Endpoint auto-linking attaches sinks and sources across the canvas, so
    // these manual-link tests start from a clean edge list.
    for (const edge of controller.edges()) {
        controller.remove_link(edge.id);
    }
    flush();

    const tool = create_connection_tool(controller);

    return { controller, tool, source, map, sink };
}

function link(source_node: { id: string }, target: { id: string }) {
    return { from: source_node.id, to: target.id };
}

describe('connection tool modes', () => {
    it('starts in arrange mode with a neutral status', () => {
        const { tool } = setup();

        expect(tool.mode()).toBe('select');
        expect(tool.status()).toEqual({
            title: 'Arrange',
            hint: 'Drag objects to move them. Select one to edit its properties.',
            tone: 'neutral',
        });
        expect(tool.pending_source()).toBeUndefined();
        expect(tool.selected_link()).toBeUndefined();
    });

    it('switches modes and clears transient state', () => {
        const { tool, map } = setup();

        tool.set_mode('link');
        flush();
        tool.handle_node_click(map.id);
        flush();

        expect(tool.pending_source()?.id).toBe(map.id);

        tool.set_mode('unlink');
        flush();

        expect(tool.mode()).toBe('unlink');
        expect(tool.pending_source()).toBeUndefined();
        expect(tool.selected_link()).toBeUndefined();
    });

    it('returns to arrange mode on cancel', () => {
        const { tool } = setup();

        tool.set_mode('link');
        flush();
        tool.cancel();
        flush();

        expect(tool.mode()).toBe('select');
    });

    it('describes unlink mode', () => {
        const { tool } = setup();

        tool.set_mode('unlink');
        flush();

        expect(tool.status()).toEqual({
            title: 'Remove link',
            hint: 'Click a highlighted link in the canvas to remove it.',
            tone: 'neutral',
        });
    });
});

describe('creating links', () => {
    it('picks a source and adds a link on the target', () => {
        const { controller, tool, source, map } = setup();

        tool.set_mode('link');
        flush();
        tool.handle_node_click(source.id);
        flush();

        expect(tool.pending_source()?.id).toBe(source.id);
        expect(tool.is_pending(source.id)).toBe(true);
        expect(tool.status()).toEqual({
            title: 'Add link',
            hint: `From ${source.label} — click a compatible downstream object.`,
            tone: 'pending',
        });

        tool.handle_node_click(map.id);
        flush();

        expect(controller.edges()).toEqual([
            { id: `${source.id}->${map.id}`, ...link(source, map) },
        ]);
        expect(tool.pending_source()).toBeUndefined();
        expect(tool.is_pending(source.id)).toBe(false);
        expect(tool.status()).toEqual({
            title: 'Link added',
            hint: `${source.label} → ${map.label}. Pick another source or switch back to Arrange.`,
            tone: 'success',
        });
        expect(controller.selected_id()).toBe(map.id);
    });

    it('rejects a source without an output port', () => {
        const { tool, sink } = setup();

        tool.set_mode('link');
        flush();
        tool.handle_node_click(sink.id);
        flush();

        expect(tool.pending_source()).toBeUndefined();
        expect(tool.status()).toEqual({
            title: 'Add link',
            hint: `${sink.label} has no output port. Pick another object.`,
            tone: 'error',
        });
    });

    it('clears the pending source when it is clicked again', () => {
        const { tool, source } = setup();

        tool.set_mode('link');
        flush();
        tool.handle_node_click(source.id);
        flush();
        tool.handle_node_click(source.id);
        flush();

        expect(tool.pending_source()).toBeUndefined();
        expect(tool.status()).toEqual({
            title: 'Add link',
            hint: 'Source cleared. Pick an object with an output port.',
            tone: 'neutral',
        });
    });

    it('surfaces a rejected link with the graph reason', () => {
        const { controller, tool, source, map } = setup();

        controller.add_link(source.id, map.id);
        flush();
        controller.add_link(source.id, map.id);

        tool.set_mode('link');
        flush();
        tool.handle_node_click(source.id);
        flush();
        tool.handle_node_click(map.id);
        flush();

        expect(tool.status()).toEqual({
            title: 'Link rejected',
            hint: 'These objects are already linked.',
            tone: 'error',
        });
        expect(tool.pending_source()?.id).toBe(source.id);
    });

    it('keeps the source pending when a link is rejected by capacity', () => {
        const { controller, tool, source, map, sink } = setup();

        controller.add_link(source.id, map.id);
        flush();

        tool.set_mode('link');
        flush();
        tool.handle_node_click(source.id);
        flush();
        tool.handle_node_click(sink.id);
        flush();

        expect(tool.status()).toEqual({
            title: 'Link rejected',
            hint: `${source.label} already uses all 1 output slot.`,
            tone: 'error',
        });
        expect(tool.pending_source()?.id).toBe(source.id);
        expect(controller.edges().map((edge) => edge.id)).toEqual([`${source.id}->${map.id}`]);
    });

    it('ignores unknown nodes', () => {
        const { tool } = setup();

        tool.set_mode('link');
        flush();
        tool.handle_node_click('missing');
        flush();

        expect(tool.pending_source()).toBeUndefined();
    });

    it('selects nodes while arranging', () => {
        const { controller, tool, map } = setup();

        tool.handle_node_click(map.id);
        flush();

        expect(controller.selected_id()).toBe(map.id);
        expect(tool.status().title).toBe('Arrange');
    });
});

describe('selecting and removing links', () => {
    function linked_setup() {
        const setup_result = setup();
        setup_result.controller.add_link(setup_result.source.id, setup_result.map.id);
        flush();
        return setup_result;
    }

    it('selects and deselects a link in arrange mode', () => {
        const { controller, tool } = linked_setup();
        const edge_id = controller.edges()[0].id;

        tool.handle_edge_click(edge_id);
        flush();

        expect(tool.selected_link()?.id).toBe(edge_id);
        expect(tool.status()).toEqual({
            title: 'Link selected',
            hint: 'Click the × button on the link to delete it, or click the canvas to cancel.',
            tone: 'pending',
        });

        tool.handle_edge_click(edge_id);
        flush();

        expect(tool.selected_link()).toBeUndefined();
    });

    it('deletes the selected link', () => {
        const { controller, tool } = linked_setup();
        const edge_id = controller.edges()[0].id;

        tool.handle_edge_click(edge_id);
        flush();

        expect(tool.delete_selected_link()).toBe(true);
        flush();

        expect(controller.edges()).toEqual([]);
        expect(tool.selected_link()).toBeUndefined();
        expect(tool.status().title).toBe('Link removed');
    });

    it('returns false when no link is selected', () => {
        const { tool } = setup();

        expect(tool.delete_selected_link()).toBe(false);
    });

    it('removes a clicked link in unlink mode', () => {
        const { controller, tool } = linked_setup();
        const edge_id = controller.edges()[0].id;

        tool.set_mode('unlink');
        flush();
        tool.handle_edge_click(edge_id);
        flush();

        expect(controller.edges()).toEqual([]);
        expect(tool.status()).toEqual({
            title: 'Link removed',
            hint: 'Click another link to remove it, or switch back to Arrange.',
            tone: 'success',
        });
    });

    it('ignores unknown links in unlink mode', () => {
        const { tool } = setup();

        tool.set_mode('unlink');
        flush();
        tool.handle_edge_click('missing');
        flush();

        expect(tool.status().title).toBe('Remove link');
    });

    it('updates slot validity immediately when a link is removed', () => {
        const { controller, tool, source, map, sink } = setup();

        controller.add_link(source.id, map.id);
        controller.add_link(map.id, sink.id);
        flush();

        expect(controller.invalid_node_ids().has(map.id)).toBe(false);
        const edge_id = `${map.id}->${sink.id}`;

        tool.set_mode('unlink');
        flush();
        tool.handle_edge_click(edge_id);
        flush();

        expect(controller.edges().map((edge) => edge.id)).toEqual([`${source.id}->${map.id}`]);
        expect(controller.invalid_node_ids().has(map.id)).toBe(true);
        expect(controller.node_issues(map.id).map((issue) => issue.key)).toContain('outputs');
    });

    it('ignores edge clicks while linking', () => {
        const { controller, tool } = linked_setup();
        const edge_id = controller.edges()[0].id;

        tool.set_mode('link');
        flush();
        tool.handle_edge_click(edge_id);
        flush();

        expect(tool.selected_link()).toBeUndefined();
    });
});

describe('background clicks', () => {
    it('clears the selected node in arrange mode', () => {
        const { controller, tool, map } = setup();

        tool.handle_node_click(map.id);
        flush();
        tool.handle_background_click();
        flush();

        expect(controller.selected_id()).toBeNull();
    });

    it('clears a pending source in link mode', () => {
        const { controller, tool, source } = setup();

        tool.set_mode('link');
        flush();
        tool.handle_node_click(source.id);
        flush();
        tool.handle_background_click();
        flush();

        expect(tool.pending_source()).toBeUndefined();
        expect(controller.selected_id()).toBe(source.id);
    });
});
