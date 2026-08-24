import { Field, SingleSelect, SingleSelectOption } from '@strapi/design-system';

import { pickLocaleCode } from '../utils/locales';

export function LocaleSelect({
  locales = [],
  value,
  onChange,
  disabled,
  name = 'ai-generate-locale',
  label = 'Generate in',
}) {
  if (!locales.length) return null;

  const selected = pickLocaleCode(locales, value);

  return (
    <Field.Root
      name={name}
      hint="The model writes titles, body, SEO, and alt text in this language, including when the source is in another language."
    >
      <Field.Label>{label}</Field.Label>
      <SingleSelect
        value={selected || undefined}
        disabled={disabled}
        onChange={(next) => onChange(String(next))}
      >
        {locales.map((item) => (
          <SingleSelectOption key={item.code} value={item.code}>
            {item.name || item.code}
            {item.isDefault ? ' (default)' : ''}
          </SingleSelectOption>
        ))}
      </SingleSelect>
      <Field.Hint />
    </Field.Root>
  );
}
