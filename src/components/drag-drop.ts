export const NODE_TYPE_MIME = 'application/x-pipeline-object-type';

export function write_node_drag_data(data_transfer: DataTransfer, type_id: string): void {
    data_transfer.setData(NODE_TYPE_MIME, type_id);
    data_transfer.setData('text/plain', type_id);
    data_transfer.effectAllowed = 'copy';
}

export function read_node_drag_data(data_transfer: DataTransfer): string | null {
    return data_transfer.getData(NODE_TYPE_MIME) || data_transfer.getData('text/plain') || null;
}
