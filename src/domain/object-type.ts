import { parse as parse_yaml } from 'yaml';
import { pluralize } from './format';

/**
 * The role is derived from the slot counts: an object without input slots is
 * a source, an object without output slots is a sink, and everything in
 * between is a transform. Schemas therefore never declare a role.
 */
export type ObjectRole = 'source' | 'transform' | 'sink';

export type PropertyType =
    'string' | 'text' | 'number' | 'boolean' | 'select' | 'json' | 'password';

const PROPERTY_TYPES: readonly PropertyType[] = [
    'string',
    'text',
    'number',
    'boolean',
    'select',
    'json',
    'password',
];

export interface PropertyDefinition {
    name: string;
    type: PropertyType;
    label?: string;
    required?: boolean;
    default?: unknown;
    description?: string;
    placeholder?: string;
    options?: string[];
    min?: number;
    max?: number;
    step?: number;
}

/** Inclusive slot capacity. Missing bounds default to 0 and 1. */
export interface SlotRange {
    min?: number;
    max?: number;
}

/**
 * Destination of one serialized property in a nested export. A string is a
 * dotted path such as `implementation.type`, `null` omits the property, and
 * the object form can additionally scale numeric values.
 */
export type ExportPropertyTarget =
    | string
    | null
    | {
          path: string | null;
          /** Multiply numeric values, for example MB to bytes. */
          multiply?: number;
      };

/**
 * Optional mapping for the nested YAML export. Types without a path fall back
 * to a top-level section named after the object type.
 */
export interface ObjectExportSchema {
    /** Dotted or segmented section path, for example `search_orchestrator.tdr.fft`. */
    path?: string | string[];
    /** Exclude this type from the nested export entirely. */
    omit?: boolean;
    /** Per-property destinations; unmapped properties keep their name. */
    properties?: Record<string, ExportPropertyTarget>;
}

/**
 * A condition is a list of object type names. `*` accepts every type, a `~`
 * prefix excludes a type, and a bare name allows only that type. An omitted
 * condition accepts every type.
 */
export type ObjectCondition = string[];

export interface ObjectTypeSchema {
    /** Unique machine name used by links and exported configuration. */
    type: string;
    name: string;
    description: string;
    icon?: string;
    color?: string;
    inputs: SlotRange;
    outputs: SlotRange;
    /** Object types accepted as upstream neighbours. */
    precondition?: ObjectCondition;
    /** Object types accepted as downstream neighbours. */
    postcondition?: ObjectCondition;
    required?: PropertyDefinition[];
    optional?: PropertyDefinition[];
    builtin?: boolean;
    export?: ObjectExportSchema;
}

/** Normalized nested-export mapping attached to an object type. */
export interface ExportPropertyMapping {
    /** Destination path; null removes the property from the nested output. */
    path: readonly string[] | null;
    /** Numeric multiplier applied before writing the value. */
    multiply: number;
}

/** A schema document as loaded from YAML or JSON. */
export interface PipelineSchema {
    version?: number;
    name?: string;
    objects?: ObjectTypeSchema[];
}

export interface PropertyIssue {
    key: string;
    message: string;
}

export interface SlotBounds {
    min: number;
    max: number;
}

export interface RoleGroup {
    role: ObjectRole;
    label: string;
    types: ObjectType[];
}

const DEFAULT_COLOR = '#7dd3fc';
const DEFAULT_ICON = '◆';
const DEFAULT_SLOT_MAX = 1;
const CONDITION_WILDCARD = '*';
const CONDITION_EXCLUDE = '~';
const DEFAULT_CONDITION: readonly string[] = Object.freeze([CONDITION_WILDCARD]);

/**
 * True when a condition allows a link to the given object type.
 *
 * A wildcard allows every type, exclusions always win, and bare names are
 * explicit allow-list entries. A list that only contains exclusions is read as
 * "everything except these types".
 */
export function condition_allows(condition: readonly string[], type_id: string): boolean {
    const exclusions = condition
        .filter((entry) => entry.startsWith(CONDITION_EXCLUDE))
        .map((entry) => entry.slice(CONDITION_EXCLUDE.length));
    if (exclusions.includes(CONDITION_WILDCARD) || exclusions.includes(type_id)) {
        return false;
    }

    const has_allow_list = condition.some(
        (entry) => entry === CONDITION_WILDCARD || !entry.startsWith(CONDITION_EXCLUDE),
    );

    if (!has_allow_list) {
        // Exclusions imply a broad set, e.g. ["~FFT"] accepts everything else.
        return condition.length > 0;
    }

    return condition.some((entry) => entry === CONDITION_WILDCARD || entry === type_id);
}

function normalize_condition(condition: ObjectCondition | undefined): readonly string[] {
    if (condition === undefined) {
        return DEFAULT_CONDITION;
    }

    return Object.freeze(
        condition.map((entry) => entry.trim()).filter((entry) => entry.length > 0),
    );
}

const ROLE_LABELS: Record<ObjectRole, string> = {
    source: 'Sources',
    transform: 'Transforms',
    sink: 'Sinks',
};

const ROLE_ORDER: readonly ObjectRole[] = ['source', 'transform', 'sink'];

function normalize_slots(slots: SlotRange | number | undefined): SlotBounds {
    if (typeof slots === 'number') {
        return { min: 0, max: Math.max(0, Math.trunc(slots)) };
    }

    return {
        min: Math.max(0, Math.trunc(slots?.min ?? 0)),
        max: Math.max(0, Math.trunc(slots?.max ?? DEFAULT_SLOT_MAX)),
    };
}

function normalize_properties(
    definitions: PropertyDefinition[] | undefined,
    required: boolean,
): PropertyDefinition[] {
    return (definitions ?? []).map((definition) =>
        Object.freeze({
            ...definition,
            label: definition.label ?? definition.name,
            required,
        }),
    );
}

function split_path(path: string): string[] {
    return path
        .split('.')
        .map((segment) => segment.trim())
        .filter((segment) => segment.length > 0);
}

function normalize_export_path(path: string | string[] | undefined): readonly string[] | null {
    if (path === undefined) {
        return null;
    }

    const segments = Array.isArray(path) ? path.map((segment) => segment.trim()) : split_path(path);
    return segments.length > 0 ? Object.freeze(segments) : null;
}

function normalize_export_properties(
    properties: Record<string, ExportPropertyTarget> | undefined,
): ReadonlyMap<string, ExportPropertyMapping> {
    const normalized = new Map<string, ExportPropertyMapping>();

    for (const [name, target] of Object.entries(properties ?? {})) {
        if (target === null) {
            normalized.set(name, { path: null, multiply: 1 });
            continue;
        }

        if (typeof target === 'string') {
            normalized.set(name, { path: Object.freeze(split_path(target)), multiply: 1 });
            continue;
        }

        normalized.set(name, {
            path: target.path === null ? null : Object.freeze(split_path(target.path)),
            multiply: target.multiply ?? 1,
        });
    }

    return normalized;
}

/**
 * A dynamically constructed object type. Every instance shares the same
 * class; behaviour is described entirely by the schema: slot ranges decide
 * the role, and the required/optional field lists drive the inspector and
 * the generated configuration.
 */
export class ObjectType {
    readonly id: string;
    readonly name: string;
    readonly description: string;
    readonly icon: string;
    readonly color: string;
    readonly min_inputs: number;
    readonly max_inputs: number;
    readonly min_outputs: number;
    readonly max_outputs: number;
    readonly precondition: readonly string[];
    readonly postcondition: readonly string[];
    readonly required_properties: readonly PropertyDefinition[];
    readonly optional_properties: readonly PropertyDefinition[];
    readonly properties: readonly PropertyDefinition[];
    readonly is_builtin: boolean;
    readonly export_path: readonly string[] | null;
    readonly export_properties: ReadonlyMap<string, ExportPropertyMapping>;
    readonly export_omit: boolean;

    constructor(schema: ObjectTypeSchema) {
        const inputs = normalize_slots(schema.inputs);
        const outputs = normalize_slots(schema.outputs);

        this.id = schema.type;
        this.name = schema.name;
        this.description = schema.description;
        this.icon = schema.icon ?? DEFAULT_ICON;
        this.color = schema.color ?? DEFAULT_COLOR;
        this.min_inputs = inputs.min;
        this.max_inputs = inputs.max;
        this.min_outputs = outputs.min;
        this.max_outputs = outputs.max;
        this.precondition = normalize_condition(schema.precondition);
        this.postcondition = normalize_condition(schema.postcondition);
        this.required_properties = Object.freeze(normalize_properties(schema.required, true));
        this.optional_properties = Object.freeze(normalize_properties(schema.optional, false));
        this.properties = Object.freeze([...this.required_properties, ...this.optional_properties]);
        this.is_builtin = schema.builtin ?? false;
        this.export_path = normalize_export_path(schema.export?.path);
        this.export_properties = normalize_export_properties(schema.export?.properties);
        this.export_omit = schema.export?.omit ?? false;
    }

    get role(): ObjectRole {
        if (this.max_inputs === 0) {
            return 'source';
        }
        if (this.max_outputs === 0) {
            return 'sink';
        }
        return 'transform';
    }

    get accepts_input(): boolean {
        return this.max_inputs > 0;
    }

    get accepts_output(): boolean {
        return this.max_outputs > 0;
    }

    /** True when this object accepts the given object type as an input. */
    accepts_precondition(type_id: string): boolean {
        return condition_allows(this.precondition, type_id);
    }

    /** True when this object can feed the given object type as an output. */
    accepts_postcondition(type_id: string): boolean {
        return condition_allows(this.postcondition, type_id);
    }

    /** True when either direction can carry more than one link. */
    get is_multi_slot(): boolean {
        return this.max_inputs > 1 || this.max_outputs > 1;
    }

    /** Compact slot capacity used by the palette and canvas badges. */
    get slot_badge(): string {
        return `${this.max_inputs}→${this.max_outputs}`;
    }

    property(name: string): PropertyDefinition | undefined {
        return this.properties.find((property) => property.name === name);
    }

    create_default_properties(): Record<string, unknown> {
        const values: Record<string, unknown> = {};

        for (const property of this.properties) {
            if (property.default !== undefined) {
                values[property.name] = property.default;
            } else if (property.required) {
                values[property.name] = empty_value_for(property.type);
            }
        }

        return values;
    }

    coerce_value(property: PropertyDefinition, value: unknown): unknown {
        switch (property.type) {
            case 'number': {
                if (is_empty_value(value)) {
                    return undefined;
                }
                const number_value = Number(typeof value === 'string' ? value.trim() : value);
                return Number.isFinite(number_value) ? number_value : value;
            }
            case 'boolean': {
                if (typeof value === 'string') {
                    const normalized = value.trim().toLowerCase();
                    if (['false', '0', 'no', 'off'].includes(normalized)) {
                        return false;
                    }
                    if (['true', '1', 'yes', 'on'].includes(normalized)) {
                        return true;
                    }
                }
                return Boolean(value);
            }
            default:
                return value;
        }
    }

    validate(values: Record<string, unknown>): PropertyIssue[] {
        const issues: PropertyIssue[] = [];

        for (const property of this.properties) {
            const value = values[property.name];
            const is_empty = is_empty_value(value);

            if (property.required && is_empty) {
                issues.push({ key: property.name, message: `${property.label} is required.` });
                continue;
            }

            if (is_empty) {
                continue;
            }

            if (property.type === 'number') {
                const number_value = Number(value);
                if (!Number.isFinite(number_value)) {
                    issues.push({ key: property.name, message: 'Enter a valid number.' });
                    continue;
                }
                if (property.min !== undefined && number_value < property.min) {
                    issues.push({
                        key: property.name,
                        message: `Must be at least ${property.min}.`,
                    });
                }
                if (property.max !== undefined && number_value > property.max) {
                    issues.push({
                        key: property.name,
                        message: `Must be at most ${property.max}.`,
                    });
                }
            }

            if (property.type === 'json' && typeof value === 'string') {
                try {
                    JSON.parse(value);
                } catch {
                    issues.push({ key: property.name, message: 'Enter valid JSON.' });
                }
            }

            if (property.type === 'select' && property.options?.length) {
                if (!property.options.includes(String(value))) {
                    issues.push({
                        key: property.name,
                        message: `Choose one of: ${property.options.join(', ')}.`,
                    });
                }
            }
        }

        return issues;
    }

    /** Compare the connected link counts with the declared slot range. */
    validate_ports(input_links: number, output_links: number): PropertyIssue[] {
        return [
            ...slot_issues('inputs', 'input', input_links, {
                min: this.min_inputs,
                max: this.max_inputs,
            }),
            ...slot_issues('outputs', 'output', output_links, {
                min: this.min_outputs,
                max: this.max_outputs,
            }),
        ];
    }

    /** Human-readable capacity used by the inspector and palette tooltips. */
    get slot_summary(): string {
        const input = describe_slots('input', this.min_inputs, this.max_inputs);
        const output = describe_slots('output', this.min_outputs, this.max_outputs);
        return `${input} · ${output}`;
    }
}

function slot_issues(
    key: 'inputs' | 'outputs',
    noun: 'input' | 'output',
    count: number,
    bounds: SlotBounds,
): PropertyIssue[] {
    const issues: PropertyIssue[] = [];

    if (count < bounds.min) {
        issues.push({
            key,
            message: `Needs at least ${pluralize(bounds.min, `${noun} link`)} (has ${count}).`,
        });
    }
    if (count > bounds.max) {
        issues.push({
            key,
            message: `Allows at most ${pluralize(bounds.max, `${noun} link`)} (has ${count}).`,
        });
    }

    return issues;
}

function describe_slots(noun: 'input' | 'output', min: number, max: number): string {
    if (min === 0 && max === 0) {
        return `no ${noun}s`;
    }
    if (min === max) {
        return `${min} ${noun}${min === 1 ? '' : 's'}`;
    }
    return `${min}–${max} ${noun}s`;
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

/** A required field is empty when it has no value or only whitespace. */
function is_empty_value(value: unknown): boolean {
    if (value === undefined || value === null) {
        return true;
    }

    return typeof value === 'string' && value.trim() === '';
}

export function create_object_type(schema: ObjectTypeSchema): ObjectType {
    return new ObjectType(schema);
}

export class ObjectTypeRegistry {
    readonly schema_name: string;
    readonly schema_version: number;
    private types_by_id = new Map<string, ObjectType>();

    constructor(schema: PipelineSchema = {}, builtins: ObjectTypeSchema[] = BUILTIN_SCHEMAS) {
        this.schema_name = schema.name ?? 'Pipeline schema';
        this.schema_version = schema.version ?? 1;

        for (const object_schema of [...(schema.objects ?? []), ...builtins]) {
            this.register(object_schema);
        }

        this.validate_condition_references();
    }

    /** Conditions may only reference types that exist in this registry. */
    private validate_condition_references(): void {
        for (const object_type of this.types_by_id.values()) {
            for (const [field, condition] of [
                ['precondition', object_type.precondition],
                ['postcondition', object_type.postcondition],
            ] as const) {
                for (const entry of condition) {
                    const target = entry.startsWith(CONDITION_EXCLUDE)
                        ? entry.slice(CONDITION_EXCLUDE.length)
                        : entry;

                    if (target === CONDITION_WILDCARD) {
                        continue;
                    }
                    if (!this.types_by_id.has(target)) {
                        throw new Error(
                            `Object type "${object_type.id}" ${field} references unknown object type "${target}".`,
                        );
                    }
                }
            }
        }
    }

    register(schema: ObjectTypeSchema): ObjectType {
        validate_schema(schema);
        if (this.types_by_id.has(schema.type)) {
            throw new Error(`Duplicate object type "${schema.type}".`);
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

    /** Palette groups are derived from the slot classification, not declared. */
    role_groups(): RoleGroup[] {
        const types = this.palette_types();

        return ROLE_ORDER.map((role) => ({
            role,
            label: ROLE_LABELS[role],
            types: types
                .filter((object_type) => object_type.role === role)
                .sort((left, right) => left.name.localeCompare(right.name)),
        })).filter((group) => group.types.length > 0);
    }
}

/**
 * Parse one YAML or JSON schema document. Uploaded schemas use the same shape
 * as the checked-in files: a top-level object with an `objects` array.
 */
export function parse_pipeline_schema(source: string, label = 'schema'): PipelineSchema {
    let parsed: unknown;

    try {
        parsed = parse_yaml(source);
    } catch (error) {
        throw new Error(`Could not parse pipeline schema ${label}: ${String(error)}`);
    }

    if (
        !parsed ||
        typeof parsed !== 'object' ||
        !Array.isArray((parsed as PipelineSchema).objects)
    ) {
        throw new Error(`Pipeline schema ${label} must define an "objects" array.`);
    }

    return parsed as PipelineSchema;
}

function validate_condition(
    schema: ObjectTypeSchema,
    field: 'precondition' | 'postcondition',
): void {
    const condition = schema[field];
    if (condition === undefined) {
        return;
    }
    if (!Array.isArray(condition)) {
        throw new Error(
            `Object type "${schema.type}" ${field} must be a list of object type names.`,
        );
    }

    for (const entry of condition) {
        if (typeof entry !== 'string' || entry.trim() === '') {
            throw new Error(
                `Object type "${schema.type}" ${field} entries must be non-empty object type names.`,
            );
        }
        if (entry.trim() === CONDITION_EXCLUDE) {
            throw new Error(
                `Object type "${schema.type}" ${field} exclusion must name an object type.`,
            );
        }
    }
}

function validate_export_path(path: unknown, context: string): void {
    const segments = typeof path === 'string' ? split_path(path) : path;

    if (!Array.isArray(segments) || segments.length === 0) {
        throw new Error(`${context} must be a non-empty path.`);
    }

    for (const segment of segments) {
        if (typeof segment !== 'string' || segment.trim() === '') {
            throw new Error(`${context} must contain non-empty path segments.`);
        }
    }
}

function validate_export(schema: ObjectTypeSchema): void {
    const definition = schema.export;
    if (definition === undefined) {
        return;
    }

    const context = `Object type "${schema.type}" export`;
    if (definition.omit !== undefined && typeof definition.omit !== 'boolean') {
        throw new Error(`${context}.omit must be a boolean.`);
    }
    if (definition.path !== undefined) {
        validate_export_path(definition.path, `${context}.path`);
    }
    if (definition.properties !== undefined) {
        if (
            typeof definition.properties !== 'object' ||
            definition.properties === null ||
            Array.isArray(definition.properties)
        ) {
            throw new Error(`${context}.properties must be a mapping.`);
        }

        for (const [name, target] of Object.entries(definition.properties)) {
            if (target === null) {
                continue;
            }
            if (typeof target === 'string') {
                validate_export_path(target, `${context}.properties.${name}`);
                continue;
            }
            if (typeof target !== 'object' || target === null) {
                throw new Error(
                    `${context}.properties.${name} must be a path, null, or a mapping.`,
                );
            }
            if (target.path !== null) {
                validate_export_path(target.path, `${context}.properties.${name}.path`);
            }
            if (target.multiply !== undefined && !Number.isFinite(target.multiply)) {
                throw new Error(`${context}.properties.${name}.multiply must be a number.`);
            }
        }
    }
}

function validate_slots(schema: ObjectTypeSchema, field: 'inputs' | 'outputs'): void {
    const slots = schema[field] as SlotRange | number;

    if (typeof slots === 'number') {
        if (!Number.isFinite(slots) || slots < 0) {
            throw new Error(
                `Object type "${schema.type}" ${field} must be a non-negative number or a slot range.`,
            );
        }
        return;
    }
    if (typeof slots !== 'object' || slots === null) {
        throw new Error(
            `Object type "${schema.type}" ${field} must be a non-negative number or a slot range.`,
        );
    }

    for (const bound of ['min', 'max'] as const) {
        const value = slots[bound];
        if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
            throw new Error(
                `Object type "${schema.type}" ${field}.${bound} must be a non-negative number.`,
            );
        }
    }
}

function validate_schema(schema: ObjectTypeSchema): void {
    if (!schema.type || !schema.name) {
        throw new Error('Object definitions require a type and a name.');
    }
    if (!schema.description || !schema.description.trim()) {
        throw new Error(`Object type "${schema.type}" must declare a description.`);
    }
    if (schema.inputs === undefined || schema.outputs === undefined) {
        throw new Error(`Object type "${schema.type}" must declare inputs and outputs.`);
    }

    validate_slots(schema, 'inputs');
    validate_slots(schema, 'outputs');

    const inputs = normalize_slots(schema.inputs);
    const outputs = normalize_slots(schema.outputs);

    if (inputs.min > inputs.max) {
        throw new Error(`Object type "${schema.type}" has inputs.min greater than inputs.max.`);
    }
    if (outputs.min > outputs.max) {
        throw new Error(`Object type "${schema.type}" has outputs.min greater than outputs.max.`);
    }
    if (inputs.max === 0 && outputs.max === 0) {
        throw new Error(`Object type "${schema.type}" must expose an input or an output slot.`);
    }

    validate_condition(schema, 'precondition');
    validate_condition(schema, 'postcondition');
    validate_export(schema);

    const property_names = new Set<string>();

    for (const [definitions, list_name] of [
        [schema.required, 'required'],
        [schema.optional, 'optional'],
    ] as const) {
        for (const property of definitions ?? []) {
            if (!property.name || !property.type) {
                throw new Error(
                    `Invalid ${list_name} field in object type "${schema.type}": name and type are required.`,
                );
            }
            if (!PROPERTY_TYPES.includes(property.type)) {
                throw new Error(
                    `Unknown field type "${String(property.type)}" in object type "${schema.type}".`,
                );
            }
            if (property_names.has(property.name)) {
                throw new Error(
                    `Duplicate field "${property.name}" in object type "${schema.type}".`,
                );
            }
            property_names.add(property.name);
        }
    }
}

/**
 * Object definitions live in YAML/JSON schema files under src/schema. Every
 * file contributes an `objects` array; the default schema is loaded eagerly.
 */
export function load_pipeline_schema(): PipelineSchema {
    const modules = import.meta.glob('../schema/*.{yaml,yml,json}', {
        eager: true,
        query: '?raw',
        import: 'default',
    }) as Record<string, string>;

    const paths = Object.keys(modules).sort();
    if (paths.length === 0) {
        throw new Error('No pipeline schema found under src/schema.');
    }

    const objects: ObjectTypeSchema[] = [];
    let name: string | undefined;
    let version: number | undefined;

    for (const path of paths) {
        const parsed = parse_pipeline_schema(modules[path], path);

        name ??= parsed.name;
        version ??= parsed.version;
        objects.push(...(parsed.objects ?? []));
    }

    return { name, version, objects };
}

export const BUILTIN_SOURCE_ID = 'builtin.source';
export const BUILTIN_SINK_ID = 'builtin.sink';

export const BUILTIN_SCHEMAS: ObjectTypeSchema[] = [
    {
        type: BUILTIN_SOURCE_ID,
        name: 'Source',
        description: 'The pipeline entry point.',
        icon: '▶',
        color: '#22d3ee',
        inputs: { min: 0, max: 0 },
        outputs: { min: 0, max: 1 },
        builtin: true,
    },
    {
        type: BUILTIN_SINK_ID,
        name: 'Sink',
        description: 'The pipeline exit point.',
        icon: '■',
        color: '#fb7185',
        inputs: { min: 0, max: 1 },
        outputs: { min: 0, max: 0 },
        builtin: true,
    },
];

export const pipeline_schema = load_pipeline_schema();
export const object_type_registry = new ObjectTypeRegistry(pipeline_schema);
