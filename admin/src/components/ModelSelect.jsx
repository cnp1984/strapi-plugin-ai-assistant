import { Field, SingleSelect, SingleSelectOption } from '@strapi/design-system';

import { configuredChoices } from '../utils/models';

export function ModelSelect({ settings, value, onChange, disabled }) {
  const choices = configuredChoices(settings);
  if (!choices.length) return null;

  return (
    <Field.Root name="ai-runtime-model">
      <Field.Label>Model</Field.Label>
      <SingleSelect
        value={value || undefined}
        placeholder="Select a model"
        disabled={disabled}
        onChange={(next) => onChange(String(next))}
      >
        {choices.map((item) => (
          <SingleSelectOption key={item.value} value={item.value}>
            {item.label}
          </SingleSelectOption>
        ))}
      </SingleSelect>
    </Field.Root>
  );
}
