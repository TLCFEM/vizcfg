import { createSignal } from 'solid-js';
import {
    ObjectTypeRegistry,
    object_type_registry,
    parse_pipeline_schema,
    pipeline_schema,
    type PipelineSchema,
} from './object-type';
import metaschema_source from '../examples/metaschema.yaml?raw';
import pal_example_source from '../examples/pal-schema.yaml?raw';
import { pluralize } from './format';

export interface SchemaInfo {
    name: string;
    version: number;
    object_count: number;
    source: string;
}

export interface SchemaLoadResult {
    ok: boolean;
    message: string;
    registry?: ObjectTypeRegistry;
}

export interface SchemaController {
    /** The registry currently used by the palette, inspector, and controller. */
    registry: () => ObjectTypeRegistry;
    info: () => SchemaInfo;
    error: () => string | null;
    status: () => string | null;
    load_text: (source: string, label?: string) => SchemaLoadResult;
    load_default: () => SchemaLoadResult;
    load_metaschema_example: () => SchemaLoadResult;
    load_pal_example: () => SchemaLoadResult;
    clear_status: () => void;
}

function describe_schema(
    registry: ObjectTypeRegistry,
    schema: PipelineSchema,
    source: string,
): SchemaInfo {
    return {
        name: schema.name ?? registry.schema_name,
        version: schema.version ?? registry.schema_version,
        object_count: registry.palette_types().length,
        source,
    };
}

/**
 * Scope the active object schema for the session. The checked-in default is
 * loaded eagerly; uploading a YAML/JSON document replaces it after the whole
 * document has been validated, so a broken file never clears the library.
 */
export function create_schema_controller(): SchemaController {
    const [registry, set_registry] = createSignal(object_type_registry);
    const [info, set_info] = createSignal(
        describe_schema(object_type_registry, pipeline_schema, 'Default schema'),
    );
    const [error, set_error] = createSignal<string | null>(null);
    const [status, set_status] = createSignal<string | null>(null);

    function apply(
        next_registry: ObjectTypeRegistry,
        schema: PipelineSchema,
        source: string,
    ): SchemaLoadResult {
        const next_info = describe_schema(next_registry, schema, source);
        const message = `Loaded ${pluralize(next_info.object_count, 'object')} from ${source}.`;

        set_registry(next_registry);
        set_info(next_info);
        set_error(null);
        set_status(message);

        return {
            ok: true,
            message,
            registry: next_registry,
        };
    }

    function fail(message: string): SchemaLoadResult {
        set_error(message);
        set_status(null);
        return { ok: false, message };
    }

    function load_text(source: string, label = 'uploaded schema'): SchemaLoadResult {
        try {
            const schema = parse_pipeline_schema(source, label);
            const next_registry = new ObjectTypeRegistry(schema);

            if (next_registry.palette_types().length === 0) {
                return fail(`Pipeline schema ${label} does not declare any objects.`);
            }

            return apply(next_registry, schema, label);
        } catch (issue) {
            return fail(issue instanceof Error ? issue.message : String(issue));
        }
    }

    function load_default(): SchemaLoadResult {
        return apply(object_type_registry, pipeline_schema, 'Default schema');
    }

    function load_metaschema_example(): SchemaLoadResult {
        return load_text(metaschema_source, 'Metaschema example schema');
    }

    function load_pal_example(): SchemaLoadResult {
        return load_text(pal_example_source, 'PAL example schema');
    }

    return {
        registry,
        info,
        error,
        status,
        load_text,
        load_default,
        load_metaschema_example,
        load_pal_example,
        clear_status: () => {
            set_error(null);
            set_status(null);
        },
    };
}
