import { For, Show, createUniqueId } from 'solid-js';
import type { PipelineNode } from '../domain/node';
import type { PropertyDefinition, PropertyIssue } from '../domain/object-type';

interface PropertyFieldProps {
    node: () => PipelineNode;
    property: PropertyDefinition;
    issue: () => PropertyIssue | undefined;
    on_change: (key: string, value: unknown) => void;
}

export default function PropertyField(props: PropertyFieldProps) {
    const field_id = createUniqueId();
    const value = () => props.node().properties[props.property.name];
    const string_value = () => (value() === undefined || value() === null ? '' : String(value()));
    const invalid = () => Boolean(props.issue());

    function handle_boolean_change(event: Event): void {
        props.on_change(props.property.name, (event.currentTarget as HTMLInputElement).checked);
    }

    return (
        <div class="property-field" data-invalid={invalid() ? '' : undefined}>
            <Show
                when={props.property.type !== 'boolean'}
                fallback={
                    <label class="switch-field">
                        <input
                            type="checkbox"
                            checked={Boolean(value())}
                            onChange={handle_boolean_change}
                        />
                        <span class="switch-field__track">
                            <span class="switch-field__thumb" />
                        </span>
                        <span class="switch-field__text">
                            {props.property.label}
                            <Show when={props.property.required}>
                                <span class="required-mark">*</span>
                            </Show>
                        </span>
                    </label>
                }
            >
                <label class="property-field__label" for={field_id}>
                    {props.property.label}
                    <Show when={props.property.required}>
                        <span class="required-mark">*</span>
                    </Show>
                </label>

                <Show when={props.property.type === 'text' || props.property.type === 'json'}>
                    <textarea
                        id={field_id}
                        class={[
                            'property-input',
                            'property-input--textarea',
                            { 'property-input--code': props.property.type === 'json' },
                        ]}
                        rows={props.property.type === 'json' ? 4 : 3}
                        value={string_value()}
                        placeholder={props.property.placeholder}
                        onInput={(event) =>
                            props.on_change(
                                props.property.name,
                                (event.currentTarget as HTMLTextAreaElement).value,
                            )
                        }
                    />
                </Show>

                <Show when={props.property.type === 'select'}>
                    <select
                        id={field_id}
                        class="property-input property-input--select"
                        value={string_value()}
                        onChange={(event) =>
                            props.on_change(
                                props.property.name,
                                (event.currentTarget as HTMLSelectElement).value,
                            )
                        }
                    >
                        <Show when={!props.property.required}>
                            <option value="">— not set —</option>
                        </Show>
                        <Show when={props.property.required && !string_value()}>
                            <option value="">Choose…</option>
                        </Show>
                        <For each={props.property.options ?? []}>
                            {(option) => <option value={option}>{option}</option>}
                        </For>
                    </select>
                </Show>

                <Show
                    when={
                        props.property.type === 'string' ||
                        props.property.type === 'password' ||
                        props.property.type === 'number'
                    }
                >
                    <input
                        id={field_id}
                        class="property-input"
                        type={props.property.type === 'number' ? 'number' : props.property.type}
                        value={string_value()}
                        placeholder={props.property.placeholder}
                        min={props.property.min}
                        max={props.property.max}
                        step={props.property.step}
                        onInput={(event) =>
                            props.on_change(
                                props.property.name,
                                (event.currentTarget as HTMLInputElement).value,
                            )
                        }
                    />
                </Show>
            </Show>

            <Show when={props.property.description}>
                <p class="property-field__hint">{props.property.description}</p>
            </Show>
            <Show when={props.issue()}>
                <p class="property-field__error">{props.issue()!.message}</p>
            </Show>
        </div>
    );
}
