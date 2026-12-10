/**
 * Canvas geometry shared by the node model, layout, and renderers.
 *
 * Cards start at PIPELINE_NODE_HEIGHT and grow in fixed row increments when a
 * schema declares more fields than fit in the base card. The formula mirrors
 * the header, padding, and parameter-row metrics in App.css so link ports and
 * layout spacing stay aligned with the rendered card.
 */
export const PIPELINE_NODE_WIDTH = 228;
/** Base card height, including the always-present issue row. */
export const PIPELINE_NODE_HEIGHT = 152;

/** Header, padding, and the reserved issue row. */
const NODE_CHROME_HEIGHT = 78;
const PARAMETER_ROW_HEIGHT = 14.7;

export function card_height_for_parameter_count(count: number): number {
    return Math.max(
        PIPELINE_NODE_HEIGHT,
        Math.ceil(NODE_CHROME_HEIGHT + PARAMETER_ROW_HEIGHT * Math.max(0, Math.trunc(count))),
    );
}
