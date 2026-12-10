import { For, Show } from 'solid-js';
import type { PipelineController } from '../domain/pipeline';
import type { PipelineNode } from '../domain/node';
import type { PropertyDefinition, PropertyIssue } from '../domain/object-type';
import { pluralize } from '../domain/format';
import PropertyField from './PropertyField';

interface InspectorProps {
    controller: PipelineController;
}

interface PropertySectionProps {
    title: string;
    node: () => PipelineNode;
    properties: readonly PropertyDefinition[];
    issues: () => PropertyIssue[];
    on_change: (id: string, key: string, value: unknown) => void;
}

function PropertySection(props: PropertySectionProps) {
    return (
        <Show when={props.properties.length > 0}>
            <section class="inspector__section">
                <h3>{props.title}</h3>
                <For each={props.properties}>
                    {(property) => (
                        <PropertyField
                            node={props.node}
                            property={property}
                            issue={() =>
                                props.issues().find((issue) => issue.key === property.name)
                            }
                            on_change={(key, value) => props.on_change(props.node().id, key, value)}
                        />
                    )}
                </For>
            </section>
        </Show>
    );
}

export default function Inspector(props: InspectorProps) {
    return (
        <Show when={props.controller.selected_node()}>
            {(node) => {
                const object_type = () => node().object_type;
                const issues = () => props.controller.node_issues(node().id);
                const link_counts = () =>
                    props.controller.link_counts().get(node().id) ?? { input: 0, output: 0 };

                return (
                    <aside
                        class="inspector floating-panel"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div class="inspector__header">
                            <div class="inspector__heading">
                                <span
                                    class="inspector__icon"
                                    style={{ color: object_type().color }}
                                >
                                    {object_type().icon}
                                </span>
                                <div>
                                    <span class="inspector__eyebrow">
                                        {object_type().role} · {object_type().slot_summary}
                                    </span>
                                    <h2>{object_type().name}</h2>
                                </div>
                            </div>
                            <button
                                type="button"
                                class="icon-button"
                                title="Close properties"
                                aria-label="Close properties"
                                onClick={() => props.controller.select_node(null)}
                            >
                                ×
                            </button>
                        </div>

                        <Show
                            when={!node().is_builtin}
                            fallback={
                                <div class="inspector__empty">
                                    <p>{object_type().description}</p>
                                </div>
                            }
                        >
                            <label class="inspector__name-field">
                                <span>Instance name</span>
                                <input
                                    class="inspector__name-input"
                                    value={node().label}
                                    onInput={(event) =>
                                        props.controller.rename_node(
                                            node().id,
                                            event.currentTarget.value,
                                        )
                                    }
                                />
                            </label>

                            <Show when={issues().length > 0}>
                                <div class="inspector__alert">
                                    {pluralize(issues().length, 'issue')} — the object is still
                                    placed on the canvas.
                                </div>
                            </Show>

                            <section class="inspector__section">
                                <h3>Ports</h3>
                                <p class="inspector__ports">
                                    Inputs {link_counts().input}/{object_type().max_inputs}
                                    {object_type().min_inputs > 0
                                        ? ` (min ${object_type().min_inputs})`
                                        : ''}
                                    <br />
                                    Outputs {link_counts().output}/{object_type().max_outputs}
                                    {object_type().min_outputs > 0
                                        ? ` (min ${object_type().min_outputs})`
                                        : ''}
                                </p>
                            </section>

                            <PropertySection
                                title="Required"
                                node={node}
                                properties={object_type().required_properties}
                                issues={issues}
                                on_change={props.controller.update_property}
                            />

                            <PropertySection
                                title="Optional"
                                node={node}
                                properties={object_type().optional_properties}
                                issues={issues}
                                on_change={props.controller.update_property}
                            />

                            <div class="inspector__footer">
                                <button
                                    type="button"
                                    class="button button--danger"
                                    onClick={() => props.controller.delete_node(node().id)}
                                >
                                    Delete object
                                </button>
                            </div>
                        </Show>
                    </aside>
                );
            }}
        </Show>
    );
}
