import { For, Show } from 'solid-js';
import { Field } from './ark-ui';
import type { PipelineNode } from '../domain/node';
import type { PropertyDefinition, PropertyIssue } from '../domain/object-type';

interface PropertyFieldProps {
    node: () => PipelineNode;
    property: PropertyDefinition;
    issue: () => PropertyIssue | undefined;
    on_change: (key: string, value: unknown) => void;
}

export default function PropertyField(props: PropertyFieldProps) {
    const value = () => props.node().properties[props.property.key];
    const string_value = () => (value() === undefined || value() === null ? '' : String(value()));

    function handle_boolean_change(event: Event): void {
        props.on_change(props.property.key, (event.currentTarget as HTMLInputElement).checked);
    }

    return (
        <Field.Root
            class="property-field"
            required={props.property.required}
            invalid={Boolean(props.issue())}
        >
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
                <Field.Label class="property-field__label">
                    {props.property.label}
                    <Show when={props.property.required}>
                        <span class="required-mark">*</span>
                    </Show>
                </Field.Label>

                <Show when={props.property.type === 'text' || props.property.type === 'json'}>
                    <Field.Textarea
                        /* eslint-disable-next-line solid/prefer-structured-class -- Ark UI needs a string class */
                        class={`property-input property-input--textarea${
                            props.property.type === 'json' ? ' property-input--code' : ''
                        }`}
                        rows={props.property.type === 'json' ? 4 : 3}
                        value={string_value()}
                        placeholder={props.property.placeholder}
                        onInput={(event: Event) =>
                            props.on_change(
                                props.property.key,
                                (event.currentTarget as HTMLTextAreaElement).value,
                            )
                        }
                    />
                </Show>

                <Show when={props.property.type === 'select'}>
                    <Field.Select
                        class="property-input property-input--select"
                        value={string_value()}
                        onChange={(event: Event) =>
                            props.on_change(
                                props.property.key,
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
                    </Field.Select>
                </Show>

                <Show
                    when={
                        props.property.type === 'string' ||
                        props.property.type === 'password' ||
                        props.property.type === 'number'
                    }
                >
                    <Field.Input
                        class="property-input"
                        type={props.property.type === 'number' ? 'number' : props.property.type}
                        value={string_value()}
                        placeholder={props.property.placeholder}
                        min={props.property.min}
                        max={props.property.max}
                        step={props.property.step}
                        onInput={(event: Event) =>
                            props.on_change(
                                props.property.key,
                                (event.currentTarget as HTMLInputElement).value,
                            )
                        }
                    />
                </Show>
            </Show>

            <Show when={props.property.description}>
                <Field.HelperText class="property-field__hint">
                    {props.property.description}
                </Field.HelperText>
            </Show>
            <Show when={props.issue()}>
                <Field.ErrorText class="property-field__error">
                    {props.issue()!.message}
                </Field.ErrorText>
            </Show>
        </Field.Root>
    );
}
