import { parse as parse_yaml } from 'yaml';

export type ObjectRole = 'source' | 'transform' | 'sink';

export type PropertyType =
    'string' | 'text' | 'number' | 'boolean' | 'select' | 'json' | 'password';

export interface PropertyDefinition {
    key: string;
    label: string;
    type: PropertyType;
    required?: boolean;
    default?: unknown;
    description?: string;
    placeholder?: string;
    options?: string[];
    min?: number;
    max?: number;
    step?: number;
}

export interface ObjectTypeSchema {
    id: string;
    name: string;
    role: ObjectRole;
    category: string;
    icon?: string;
    color?: string;
    description?: string;
    extends?: string;
    builtin?: boolean;
    properties?: PropertyDefinition[];
}

export interface PropertyIssue {
    key: string;
    message: string;
}

const DEFAULT_COLOR = '#7dd3fc';
const DEFAULT_ICON = '◆';

/**
 * Base class for every object type. Concrete subclasses describe the port
 * behaviour of a role; definitions themselves stay data-driven.
 */
export abstract class ObjectType {
    readonly id: string;
    readonly name: string;
    readonly role: ObjectRole;
    readonly category: string;
    readonly icon: string;
    readonly color: string;
    readonly description: string;
    readonly properties: readonly PropertyDefinition[];
    readonly is_builtin: boolean;

    constructor(schema: ObjectTypeSchema) {
        this.id = schema.id;
        this.name = schema.name;
        this.role = schema.role;
        this.category = schema.category;
        this.icon = schema.icon ?? DEFAULT_ICON;
        this.color = schema.color ?? DEFAULT_COLOR;
        this.description = schema.description ?? '';
        this.properties = Object.freeze(
            (schema.properties ?? []).map((property) => Object.freeze({ ...property })),
        );
        this.is_builtin = schema.builtin ?? false;
    }

    abstract get accepts_input(): boolean;

    abstract get accepts_output(): boolean;

    get required_properties(): PropertyDefinition[] {
        return this.properties.filter((property) => property.required);
    }

    get optional_properties(): PropertyDefinition[] {
        return this.properties.filter((property) => !property.required);
    }

    property(key: string): PropertyDefinition | undefined {
        return this.properties.find((property) => property.key === key);
    }

    create_default_properties(): Record<string, unknown> {
        const values: Record<string, unknown> = {};
        for (const property of this.properties) {
            if (property.default !== undefined) {
                values[property.key] = property.default;
            } else if (property.required) {
                values[property.key] = empty_value_for(property.type);
            }
        }
        return values;
    }

    coerce_value(property: PropertyDefinition, value: unknown): unknown {
        switch (property.type) {
            case 'number': {
                if (value === '' || value === null || value === undefined) {
                    return undefined;
                }
                const number_value = Number(value);
                return Number.isFinite(number_value) ? number_value : value;
            }
            case 'boolean':
                return Boolean(value);
            default:
                return value;
        }
    }

    validate(values: Record<string, unknown>): PropertyIssue[] {
        const issues: PropertyIssue[] = [];

        for (const property of this.properties) {
            const value = values[property.key];
            const is_empty = value === undefined || value === null || value === '';

            if (property.required && is_empty) {
                issues.push({ key: property.key, message: `${property.label} is required.` });
                continue;
            }

            if (is_empty) {
                continue;
            }

            if (property.type === 'number') {
                const number_value = Number(value);
                if (!Number.isFinite(number_value)) {
                    issues.push({ key: property.key, message: 'Enter a valid number.' });
                    continue;
                }
                if (property.min !== undefined && number_value < property.min) {
                    issues.push({
                        key: property.key,
                        message: `Must be at least ${property.min}.`,
                    });
                }
                if (property.max !== undefined && number_value > property.max) {
                    issues.push({
                        key: property.key,
                        message: `Must be at most ${property.max}.`,
                    });
                }
            }

            if (property.type === 'json') {
                try {
                    JSON.parse(String(value));
                } catch {
                    issues.push({ key: property.key, message: 'Enter valid JSON.' });
                }
            }

            if (property.type === 'select' && property.options?.length) {
                if (!property.options.includes(String(value))) {
                    issues.push({
                        key: property.key,
                        message: `Choose one of: ${property.options.join(', ')}.`,
                    });
                }
            }
        }

        return issues;
    }
}

export class SourceObjectType extends ObjectType {
    get accepts_input(): boolean {
        return false;
    }

    get accepts_output(): boolean {
        return true;
    }
}

export class TransformObjectType extends ObjectType {
    get accepts_input(): boolean {
        return true;
    }

    get accepts_output(): boolean {
        return true;
    }
}

export class SinkObjectType extends ObjectType {
    get accepts_input(): boolean {
        return true;
    }

    get accepts_output(): boolean {
        return false;
    }
}

function empty_value_for(property_type: PropertyType): unknown {
    switch (property_type) {
        case 'number':
            return 0;
        case 'boolean':
            return false;
        default:
            return '';
    }
}

export function create_object_type(schema: ObjectTypeSchema): ObjectType {
    switch (schema.role) {
        case 'source':
            return new SourceObjectType(schema);
        case 'sink':
            return new SinkObjectType(schema);
        case 'transform':
            return new TransformObjectType(schema);
        default:
            throw new Error(`Unknown object role "${String(schema.role)}" in "${schema.id}".`);
    }
}

export class ObjectTypeRegistry {
    private types_by_id = new Map<string, ObjectType>();

    constructor(schemas: ObjectTypeSchema[]) {
        for (const schema of resolve_inheritance(schemas)) {
            this.register(schema);
        }
    }

    register(schema: ObjectTypeSchema): ObjectType {
        validate_schema(schema);
        if (this.types_by_id.has(schema.id)) {
            throw new Error(`Duplicate object type id "${schema.id}".`);
        }
        const object_type = create_object_type(schema);
        this.types_by_id.set(object_type.id, object_type);
        return object_type;
    }

    get(id: string): ObjectType | undefined {
        return this.types_by_id.get(id);
    }

    require(id: string): ObjectType {
        const object_type = this.get(id);
        if (!object_type) {
            throw new Error(`Unknown object type "${id}".`);
        }
        return object_type;
    }

    all(): ObjectType[] {
        return [...this.types_by_id.values()];
    }

    palette_types(): ObjectType[] {
        return this.all().filter((object_type) => !object_type.is_builtin);
    }

    categories(): Array<{ name: string; types: ObjectType[] }> {
        const grouped = new Map<string, ObjectType[]>();

        for (const object_type of this.palette_types()) {
            const types = grouped.get(object_type.category) ?? [];
            types.push(object_type);
            grouped.set(object_type.category, types);
        }

        return [...grouped.entries()]
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([name, types]) => ({
                name,
                types: types.sort((left, right) => left.name.localeCompare(right.name)),
            }));
    }
}

function validate_schema(schema: ObjectTypeSchema): void {
    if (!schema.id || !schema.name || !schema.role || !schema.category) {
        throw new Error('Object types require id, name, role and category.');
    }

    const property_keys = new Set<string>();
    for (const property of schema.properties ?? []) {
        if (!property.key || !property.label || !property.type) {
            throw new Error(`Invalid property in object type "${schema.id}".`);
        }
        if (property_keys.has(property.key)) {
            throw new Error(`Duplicate property "${property.key}" in object type "${schema.id}".`);
        }
        property_keys.add(property.key);
    }
}

function resolve_inheritance(schemas: ObjectTypeSchema[]): ObjectTypeSchema[] {
    const schemas_by_id = new Map(schemas.map((schema) => [schema.id, schema]));
    const resolved_by_id = new Map<string, ObjectTypeSchema>();

    const resolve_one = (schema: ObjectTypeSchema, stack: string[]): ObjectTypeSchema => {
        const cached = resolved_by_id.get(schema.id);
        if (cached) {
            return cached;
        }

        if (stack.includes(schema.id)) {
            throw new Error(
                `Circular object type inheritance: ${[...stack, schema.id].join(' -> ')}`,
            );
        }

        if (!schema.extends) {
            const resolved = { ...schema };
            resolved_by_id.set(schema.id, resolved);
            return resolved;
        }

        const parent = schemas_by_id.get(schema.extends);
        if (!parent) {
            throw new Error(`Object type "${schema.id}" extends unknown type "${schema.extends}".`);
        }

        const resolved_parent = resolve_one(parent, [...stack, schema.id]);
        const merged_properties = merge_properties(
            resolved_parent.properties ?? [],
            schema.properties ?? [],
        );

        const resolved: ObjectTypeSchema = {
            ...resolved_parent,
            ...schema,
            properties: merged_properties,
        };
        resolved_by_id.set(schema.id, resolved);
        return resolved;
    };

    return schemas.map((schema) => resolve_one(schema, []));
}

function merge_properties(
    parent_properties: PropertyDefinition[],
    child_properties: PropertyDefinition[],
): PropertyDefinition[] {
    const merged = new Map<string, PropertyDefinition>();

    for (const property of parent_properties) {
        merged.set(property.key, property);
    }
    for (const property of child_properties) {
        const parent_property = merged.get(property.key);
        merged.set(property.key, { ...parent_property, ...property });
    }

    return [...merged.values()];
}

export const BUILTIN_SOURCE_ID = 'builtin.source';
export const BUILTIN_SINK_ID = 'builtin.sink';

export const BUILTIN_SCHEMAS: ObjectTypeSchema[] = [
    {
        id: BUILTIN_SOURCE_ID,
        name: 'Source',
        role: 'source',
        category: 'Built-in',
        icon: '▶',
        color: '#22d3ee',
        description: 'The pipeline entry point.',
        builtin: true,
    },
    {
        id: BUILTIN_SINK_ID,
        name: 'Sink',
        role: 'sink',
        category: 'Built-in',
        icon: '■',
        color: '#fb7185',
        description: 'The pipeline exit point.',
        builtin: true,
    },
];

/**
 * Object definitions are plain YAML/JSON modules. Vite inlines them at build
 * time through a raw glob, so adding a file is enough to add a palette entry.
 */
export function load_object_type_registry(): ObjectTypeRegistry {
    const modules = import.meta.glob('../object-types/**/*.{yaml,yml,json}', {
        eager: true,
        query: '?raw',
        import: 'default',
    }) as Record<string, string>;

    const schemas: ObjectTypeSchema[] = [];
    const sorted_paths = Object.keys(modules).sort();

    for (const path of sorted_paths) {
        const source = modules[path];
        let schema: ObjectTypeSchema;

        try {
            schema = path.endsWith('.json')
                ? (JSON.parse(source) as ObjectTypeSchema)
                : (parse_yaml(source) as ObjectTypeSchema);
        } catch (error) {
            throw new Error(`Could not parse object type file ${path}: ${String(error)}`);
        }

        schemas.push(schema);
    }

    return new ObjectTypeRegistry([...schemas, ...BUILTIN_SCHEMAS]);
}

export const object_type_registry = load_object_type_registry();
