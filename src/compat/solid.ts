/**
 * Solid 1.x compatibility layer used only for Ark UI and Zag packages.
 *
 * Ark UI 5.x is built against Solid 1.x. Solid 2 removed or reshaped a handful
 * of primitives it relies on. The application itself imports the real
 * `solid-js` package; the Vite plugin in `vite.config.ts` redirects imports
 * that originate inside Ark UI / Zag to this module.
 */
import {
    createContext as create_context_v2,
    createEffect as create_effect_v2,
    createTrackedEffect,
    onCleanup as on_cleanup_v2,
    onSettled,
    useContext as useContext_v2,
    type EffectOptions,
} from 'solid-js';

export * from 'solid-js';

type ContextProvider<T> = ((props: { value: T; children?: unknown }) => unknown) & { id?: symbol };

interface SolidOneContext<T> {
    id?: symbol;
    Provider: ContextProvider<T>;
    defaultValue?: T;
}

/*
 * Solid 1 returns `undefined` from `useContext` when no provider exists;
 * Solid 2 throws unless the context has a default value. This sentinel keeps
 * optional Ark UI contexts (for example `Fieldset`) optional.
 */
const OPTIONAL_CONTEXT = Symbol('optional-context');

/**
 * Solid 1.x contexts are objects with a `.Provider` component. Solid 2 uses
 * the provider function directly, so Ark UI's `Context.Provider` lookup would
 * otherwise resolve to `undefined`.
 */
export function createContext<T>(default_value?: T): SolidOneContext<T> {
    const provider = create_context_v2(
        default_value === undefined ? (OPTIONAL_CONTEXT as unknown as T) : default_value,
    ) as ContextProvider<T>;
    return {
        id: provider.id,
        Provider: provider,
        defaultValue: default_value,
    };
}

export function useContext<T>(context: SolidOneContext<T> | ContextProvider<T>): T | undefined {
    const provider = typeof context === 'function' ? context : context.Provider;
    const value = useContext_v2(provider as never) as T | typeof OPTIONAL_CONTEXT;
    return value === OPTIONAL_CONTEXT ? undefined : value;
}

type CleanupFunction = () => void;

let cleanup_collector: CleanupFunction[] | null = null;

function run_with_cleanup_collection(callback: () => unknown): CleanupFunction {
    const previous_collector = cleanup_collector;
    const collected_cleanups: CleanupFunction[] = [];
    cleanup_collector = collected_cleanups;

    let result: unknown;
    try {
        result = callback();
    } finally {
        cleanup_collector = previous_collector;
    }

    return () => {
        if (typeof result === 'function') {
            (result as CleanupFunction)();
        }
        for (const cleanup of collected_cleanups) {
            cleanup();
        }
    };
}

/**
 * Solid 1.x allowed onCleanup inside effects. Solid 2 asks libraries to return
 * cleanup functions instead. Collect those calls and hand them back to the
 * owning primitive as a single cleanup.
 */
export function onCleanup(cleanup: CleanupFunction): CleanupFunction {
    if (cleanup_collector) {
        cleanup_collector.push(cleanup);
        return cleanup;
    }
    return on_cleanup_v2(cleanup);
}

export function createEffect<T>(
    compute: (previous?: T) => T,
    apply?: ((value: T, previous?: T) => void | CleanupFunction) | EffectOptions,
    options?: EffectOptions,
): void {
    if (apply === undefined) {
        createTrackedEffect(() => run_with_cleanup_collection(compute), options);
        return;
    }

    if (typeof apply === 'function') {
        create_effect_v2(compute, apply, options);
        return;
    }

    create_effect_v2(compute, apply as never, options);
}

export function onMount(callback: () => void | CleanupFunction): void {
    onSettled(() => run_with_cleanup_collection(callback));
}

interface OnOptions {
    defer?: boolean;
}

/**
 * Solid 1.x `on(deps, fn)` helper. The returned function is expected to be
 * called from a tracking scope, which is how Ark UI uses it.
 */
export function on<T>(
    deps: (() => T) | Array<() => unknown>,
    callback: (input: T, previous_input: T | undefined, previous_result: unknown) => unknown,
    options: OnOptions = {},
): (previous_result?: unknown) => unknown {
    const read_deps = (): unknown => {
        if (Array.isArray(deps)) {
            return deps.map((dep) => dep());
        }
        return deps();
    };

    let initialized = false;
    let previous_input: unknown;

    return (previous_result?: unknown) => {
        const next_input = read_deps();

        if (!initialized) {
            initialized = true;
            previous_input = next_input;
            if (options.defer) {
                return previous_result;
            }
            return callback(next_input as T, undefined, previous_result);
        }

        const changed = Array.isArray(next_input)
            ? !Array.isArray(previous_input) ||
              next_input.length !== previous_input.length ||
              next_input.some((value, index) => value !== (previous_input as unknown[])[index])
            : next_input !== previous_input;

        if (!changed) {
            return previous_result;
        }

        const old_input = previous_input;
        previous_input = next_input;
        return callback(next_input as T, old_input as T, previous_result);
    };
}

export function createComputed(callback: () => void): void {
    createTrackedEffect(callback);
}

export function batch<T>(callback: () => T): T {
    return callback();
}

type Props = Record<string, unknown>;
type MaybeAccessorProps = Props | (() => Props | undefined) | undefined;

function resolve_props(source: MaybeAccessorProps): Props | undefined {
    return typeof source === 'function' ? source() : source;
}

function define_getter(target: Props, source: Props, key: string): void {
    const descriptor = Object.getOwnPropertyDescriptor(source, key);
    Object.defineProperty(
        target,
        key,
        descriptor?.get
            ? descriptor
            : {
                  enumerable: true,
                  configurable: true,
                  get: () => source[key],
              },
    );
}

/**
 * Solid 1 mergeProps semantics: a later source overrides an earlier one, but
 * only when its value is defined. Reading through the proxy keeps getters and
 * Accessor-returning sources live, matching how Solid 1 libraries use it.
 */
export function mergeProps(...sources: MaybeAccessorProps[]): Props {
    const merged = new Proxy<Props>(
        {},
        {
            get(_target, key) {
                if (typeof key !== 'string') {
                    return undefined;
                }
                for (let index = sources.length - 1; index >= 0; index -= 1) {
                    const source = resolve_props(sources[index]);
                    const value = source?.[key];
                    if (value !== undefined) {
                        return value;
                    }
                }
                return undefined;
            },
            has(_target, key) {
                return sources.some((source) => {
                    const resolved = resolve_props(source);
                    return resolved ? key in resolved : false;
                });
            },
            ownKeys() {
                const keys = new Set<string>();
                for (const source of sources) {
                    const resolved = resolve_props(source);
                    for (const key of Object.keys(resolved ?? {})) {
                        keys.add(key);
                    }
                }
                return [...keys];
            },
            getOwnPropertyDescriptor(_target, key) {
                if (typeof key !== 'string') {
                    return undefined;
                }
                for (const source of sources) {
                    const resolved = resolve_props(source);
                    if (resolved && key in resolved) {
                        return { enumerable: true, configurable: true };
                    }
                }
                return undefined;
            },
        },
    );

    return merged;
}

/**
 * Split props into one object per requested key group plus a trailing object
 * with everything else. Getters are preserved so reactive props stay reactive.
 */
export function splitProps(props: Props, ...groups: Array<string | string[]>): [Props, ...Props[]] {
    const key_groups = groups.map((group) => (Array.isArray(group) ? group : [group]));
    const requested_keys = new Set(key_groups.flat());
    const picked = key_groups.map(() => ({}) as Props);

    key_groups.forEach((group, index) => {
        for (const key of group) {
            if (key in props) {
                define_getter(picked[index], props, key);
            }
        }
    });

    const rest: Props = {};
    for (const key of Object.keys(props)) {
        if (!requested_keys.has(key)) {
            define_getter(rest, props, key);
        }
    }

    const [first, ...remaining] = picked;
    return (first ? [first, ...remaining, rest] : [rest]) as [Props, ...Props[]];
}
