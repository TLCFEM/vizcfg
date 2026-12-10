import type { ObjectType, PropertyIssue } from './object-type';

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

    get is_valid(): boolean {
        return this.issues.length === 0;
    }

    get summary(): string {
        const required_keys = this.object_type.required_properties.map((property) => property.key);
        const visible_keys = required_keys.length
            ? required_keys
            : this.object_type.properties.slice(0, 2).map((property) => property.key);

        return visible_keys
            .map((key) => {
                const value = this.properties[key];
                const text = value === undefined || value === '' ? '—' : String(value);
                return `${key}: ${text.length > 28 ? `${text.slice(0, 27)}…` : text}`;
            })
            .join(' · ');
    }

    with_position(position: NodePosition): PipelineNode {
        return new PipelineNode(this.id, this.object_type, this.label, position, this.properties);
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

    serialized_properties(): Record<string, unknown> {
        const output: Record<string, unknown> = {};

        for (const [key, value] of Object.entries(this.properties)) {
            const property = this.object_type.property(key);
            if (!property) {
                output[key] = value;
                continue;
            }

            if (property.type === 'json' && typeof value === 'string') {
                try {
                    output[key] = JSON.parse(value);
                } catch {
                    output[key] = value;
                }
                continue;
            }

            output[key] = value;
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
