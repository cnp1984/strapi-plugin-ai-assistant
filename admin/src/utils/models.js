const SESSION_KEY = 'ai-assistant.model-choice';

export function choiceValue(provider, model) {
  if (!provider || !model) return '';
  return `${provider}::${model}`;
}

export function parseChoice(value) {
  const raw = String(value || '');
  const split = raw.indexOf('::');
  if (split <= 0) return { provider: '', model: '' };
  return {
    provider: raw.slice(0, split),
    model: raw.slice(split + 2),
  };
}

export function configuredChoices(settings) {
  const list = [];
  for (const item of settings?.providers || []) {
    if (!item.configured) continue;
    for (const model of item.models || []) {
      const id = typeof model === 'string' ? model : model.id;
      const label = typeof model === 'string' ? model : model.label || id;
      if (!id) continue;
      const isDefault =
        item.id === settings?.provider && id === settings?.model;
      list.push({
        value: choiceValue(item.id, id),
        label: `${item.label} · ${label}${isDefault ? ' (default)' : ''}`,
        provider: item.id,
        model: id,
      });
    }
  }

  const fallback = choiceValue(settings?.provider, settings?.model);
  if (fallback && !list.some((item) => item.value === fallback)) {
    const provider = settings?.providers?.find(
      (item) => item.id === settings.provider && item.configured,
    );
    if (provider) {
      list.unshift({
        value: fallback,
        label: `${provider.label} · ${settings.model} (default)`,
        provider: settings.provider,
        model: settings.model,
      });
    }
  }

  return list;
}

export function resolveChoice(settings) {
  const choices = configuredChoices(settings);
  try {
    const stored = sessionStorage.getItem(SESSION_KEY);
    if (stored && choices.some((item) => item.value === stored)) {
      return stored;
    }
  } catch {
    // ignore
  }
  const fromSettings = choiceValue(settings?.provider, settings?.model);
  if (fromSettings && choices.some((item) => item.value === fromSettings)) {
    return fromSettings;
  }
  return choices[0]?.value || '';
}

export function rememberChoice(value) {
  try {
    if (value) sessionStorage.setItem(SESSION_KEY, value);
  } catch {
    // ignore
  }
}
