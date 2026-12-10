import type { ObjectType, PropertyIssue } from './object-type';
import { card_height_for_parameter_count } from './dimensions';

export interface NodePosition {
    x: number;
    y: number;
}

export interface SerializedNode {
    id: string;
    type: string;
    label: string;
    properties: Record<string, unknown>;
}

/** One configured field, ready to render on a node card. */
export interface NodeParameter {
    key: string;
    label: string;
    value: string;
}

const PARAMETER_VALUE_LIMIT = 24;

function format_parameter_value(value: unknown): string {
    if (value === undefined || value === null || value === '') {
        return '—';
    }
    if (typeof value === 'string') {
        return value;
    }
    if (typeof value === 'boolean' || typeof value === 'number') {
        return String(value);
    }

    try {
        return JSON.stringify(value);
    } catch {
        return String(value);
    }
}

/** Shorten a value for the compact card grid; the full value stays in the title. */
export function truncate_parameter_value(value: string): string {
    return value.length > PARAMETER_VALUE_LIMIT
        ? `${value.slice(0, PARAMETER_VALUE_LIMIT - 1)}…`
        : value;
}

/**
 * A configured instance of an object type. Instances are immutable: edits
 * return a new instance, which keeps reactive updates predictable.
 */
export class PipelineNode {
    constructor(
        readonly id: string,
        readonly object_type: ObjectType,
        readonly label: string,
        readonly position: NodePosition,
        readonly properties: Readonly<Record<string, unknown>>,
    ) {}

    get is_builtin(): boolean {
        return this.object_type.is_builtin;
    }

    get accepts_input(): boolean {
        return this.object_type.accepts_input;
    }

    get accepts_output(): boolean {
        return this.object_type.accepts_output;
    }

    get issues(): PropertyIssue[] {
        return this.object_type.validate(this.properties);
    }

    /**
     * Property issues plus slot-range issues for the current connection
     * counts. The controller owns edges, so it supplies the counts.
     */
    issues_for_links(input_links: number, output_links: number): PropertyIssue[] {
        return [...this.issues, ...this.object_type.validate_ports(input_links, output_links)];
    }

    /**
     * Every configured field plus required fields that still need a value, so
     * the card can show the whole configuration rather than a hand-picked
     * subset. Undeclared values are ignored.
     */
    get parameters(): NodeParameter[] {
        return this.object_type.properties
            .filter((property) => property.required || this.properties[property.name] !== undefined)
            .map((property) => ({
                key: property.name,
                label: property.label ?? property.name,
                value: format_parameter_value(this.properties[property.name]),
            }));
    }

    /** Height in canvas units; grows so every parameter row stays visible. */
    get card_height(): number {
        return card_height_for_parameter_count(this.parameters.length);
    }

    with_position(position: NodePosition): PipelineNode {
        return new PipelineNode(this.id, this.object_type, this.label, position, this.properties);
    }

    /** Rebind an existing instance when a newly loaded schema defines its type. */
    with_object_type(object_type: ObjectType): PipelineNode {
        return new PipelineNode(this.id, object_type, this.label, this.position, this.properties);
    }

    with_label(label: string): PipelineNode {
        return new PipelineNode(this.id, this.object_type, label, this.position, this.properties);
    }

    with_property(key: string, value: unknown): PipelineNode {
        const property = this.object_type.property(key);
        const next_value = property ? this.object_type.coerce_value(property, value) : value;

        return new PipelineNode(this.id, this.object_type, this.label, this.position, {
            ...this.properties,
            [key]: next_value,
        });
    }

    /**
     * Only fields declared by the schema are exported, in declaration order.
     * Values that were never configured are left out so the generated config
     * stays readable.
     */
    serialized_properties(): Record<string, unknown> {
        const output: Record<string, unknown> = {};

        for (const property of this.object_type.properties) {
            const value = this.properties[property.name];
            if (value === undefined) {
                continue;
            }

            if (property.type === 'json' && typeof value === 'string') {
                try {
                    output[property.name] = JSON.parse(value);
                } catch {
                    output[property.name] = value;
                }
                continue;
            }

            output[property.name] = value;
        }

        return output;
    }

    to_serialized(): SerializedNode {
        return {
            id: this.id,
            type: this.object_type.id,
            label: this.label,
            properties: this.serialized_properties(),
        };
    }
}
