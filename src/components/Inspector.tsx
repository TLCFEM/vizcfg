import { For, Show } from 'solid-js';
import type { PipelineController } from '../domain/pipeline';
import type { PropertyDefinition } from '../domain/object-type';
import PropertyField from './PropertyField';

interface InspectorProps {
    controller: PipelineController;
}

export default function Inspector(props: InspectorProps) {
    const node = () => props.controller.selected_node()!;

    return (
        <Show when={node()}>
            <aside class="inspector floating-panel" onClick={(event) => event.stopPropagation()}>
                <div class="inspector__header">
                    <div class="inspector__heading">
                        <span class="inspector__icon" style={{ color: node()!.object_type.color }}>
                            {node()!.object_type.icon}
                        </span>
                        <div>
                            <span class="inspector__eyebrow">
                                {node()!.object_type.category} · {node()!.object_type.role}
                            </span>
                            <h2>{node()!.object_type.name}</h2>
                        </div>
                    </div>
                    <button
                        type="button"
                        class="icon-button"
                        title="Close properties"
                        onClick={() => props.controller.select_node(null)}
                    >
                        ×
                    </button>
                </div>

                <Show
                    when={!node()!.is_builtin}
                    fallback={
                        <div class="inspector__empty">
                            <p>
                                {node()!.object_type.name} is a fixed endpoint. It only carries a
                                single {node()!.accepts_output ? 'output' : 'input'} port.
                            </p>
                        </div>
                    }
                >
                    <label class="inspector__name-field">
                        <span>Instance name</span>
                        <input
                            class="inspector__name-input"
                            value={node()!.label}
                            onInput={(event) =>
                                props.controller.rename_node(node()!.id, event.currentTarget.value)
                            }
                        />
                    </label>

                    <Show when={node()!.issues.length > 0}>
                        <div class="inspector__alert">
                            {node()!.issues.length} property issue
                            {node()!.issues.length === 1 ? '' : 's'} — the object is still placed on
                            the canvas.
                        </div>
                    </Show>

                    <Show when={node()!.object_type.required_properties.length > 0}>
                        <section class="inspector__section">
                            <h3>Required</h3>
                            <For each={node()!.object_type.required_properties}>
                                {(property: PropertyDefinition) => (
                                    <PropertyField
                                        node={node}
                                        property={property}
                                        issue={() =>
                                            node()!.issues.find(
                                                (issue) => issue.key === property.key,
                                            )
                                        }
                                        on_change={(key, value) =>
                                            props.controller.update_property(node()!.id, key, value)
                                        }
                                    />
                                )}
                            </For>
                        </section>
                    </Show>

                    <Show when={node()!.object_type.optional_properties.length > 0}>
                        <section class="inspector__section">
                            <h3>Optional</h3>
                            <For each={node()!.object_type.optional_properties}>
                                {(property: PropertyDefinition) => (
                                    <PropertyField
                                        node={node}
                                        property={property}
                                        issue={() =>
                                            node()!.issues.find(
                                                (issue) => issue.key === property.key,
                                            )
                                        }
                                        on_change={(key, value) =>
                                            props.controller.update_property(node()!.id, key, value)
                                        }
                                    />
                                )}
                            </For>
                        </section>
                    </Show>

                    <div class="inspector__footer">
                        <button
                            type="button"
                            class="button button--danger"
                            onClick={() => props.controller.delete_node(node()!.id)}
                        >
                            Delete object
                        </button>
                    </div>
                </Show>
            </aside>
        </Show>
    );
}
