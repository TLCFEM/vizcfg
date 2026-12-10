import { For, Show } from 'solid-js';
import type { PipelineController } from '../domain/pipeline';
import type { PropertyDefinition } from '../domain/object-type';
import PropertyField from './PropertyField';

interface InspectorProps {
    controller: PipelineController;
}

export default function Inspector(props: InspectorProps) {
    const node = () => props.controller.selected_node()!;
    const issues = () => props.controller.node_issues(node().id);
    const link_counts = () =>
        props.controller.link_counts().get(node().id) ?? { input: 0, output: 0 };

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
                                {node()!.object_type.role} · {node()!.object_type.slot_summary}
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
                            <p>{node()!.object_type.description}</p>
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

                    <Show when={issues().length > 0}>
                        <div class="inspector__alert">
                            {issues().length} issue{issues().length === 1 ? '' : 's'} — the object
                            is still placed on the canvas.
                        </div>
                    </Show>

                    <section class="inspector__section">
                        <h3>Ports</h3>
                        <p class="inspector__ports">
                            Inputs {link_counts().input}/{node()!.object_type.max_inputs}
                            {node()!.object_type.min_inputs > 0
                                ? ` (min ${node()!.object_type.min_inputs})`
                                : ''}
                            <br />
                            Outputs {link_counts().output}/{node()!.object_type.max_outputs}
                            {node()!.object_type.min_outputs > 0
                                ? ` (min ${node()!.object_type.min_outputs})`
                                : ''}
                        </p>
                    </section>

                    <Show when={node()!.object_type.required_properties.length > 0}>
                        <section class="inspector__section">
                            <h3>Required</h3>
                            <For each={node()!.object_type.required_properties}>
                                {(property: PropertyDefinition) => (
                                    <PropertyField
                                        node={node}
                                        property={property}
                                        issue={() =>
                                            issues().find((issue) => issue.key === property.name)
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
                                            issues().find((issue) => issue.key === property.name)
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
