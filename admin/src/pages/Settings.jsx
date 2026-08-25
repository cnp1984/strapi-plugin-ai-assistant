import {
  Alert,
  Box,
  Button,
  Checkbox,
  Divider,
  Field,
  Flex,
  SingleSelect,
  SingleSelectOption,
  TextInput,
  Textarea,
  Typography,
} from '@strapi/design-system';
import { Layouts, Page, useFetchClient, useNotification } from '@strapi/strapi/admin';
import { useEffect, useState } from 'react';

import { PLUGIN_ID } from '../pluginId';
import { setSettingsCache } from '../utils/settingsCache';

function notify(toggleNotification, type, message) {
  if (typeof toggleNotification !== 'function') return;
  toggleNotification({ type, message });
}

function inputValue(event) {
  return typeof event === 'string' ? event : event?.target?.value || '';
}

function Card({ children }) {
  return (
    <Box background="neutral0" padding={6} shadow="filterShadow" hasRadius>
      {children}
    </Box>
  );
}

function DocumentParsingNote({ parsers }) {
  const items = parsers?.packages || [];
  const ready = Boolean(parsers?.ready);
  const missing = items.filter((item) => item.required !== false && !item.installed);
  const sharp = items.find((item) => item.id === 'sharp');

  return (
    <Flex direction="column" alignItems="stretch" gap={2}>
      <Typography variant="delta">Document uploads</Typography>
      <Typography variant="pi" textColor="neutral600">
        Word (.docx) and PDF text/images use mammoth, jszip, pdf-parse, and
        unpdf (shipped with this plugin). Max 6 MB. Old .doc files are not
        supported. PDF cover images also need sharp, which Strapi usually
        already provides.
      </Typography>
      <Typography variant="pi" textColor={ready ? 'success600' : 'danger600'}>
        {ready
          ? 'Word and PDF parsing is installed on this server.'
          : `Missing: ${
              missing.map((item) => `${item.id} (${item.use})`).join(', ') ||
              'mammoth, jszip, pdf-parse, unpdf'
            }. Reinstall the plugin dependencies and rebuild Strapi.`}
      </Typography>
      {ready && sharp && !sharp.installed && (
        <Typography variant="pi" textColor="neutral600">
          sharp is not resolvable here. Text from PDFs still works; cover
          images from PDFs may be skipped. Run npm install sharp in the Strapi
          app if you need those images.
        </Typography>
      )}
    </Flex>
  );
}

function modelChoices(models, current) {
  const list = (models || []).map((item) =>
    typeof item === 'string' ? { id: item, label: item } : item,
  );
  if (current && !list.some((item) => item.id === current)) {
    return [{ id: current, label: `${current} (saved)` }, ...list];
  }
  return list;
}

function keyHint(item, removing, typed) {
  if (removing) return 'This key will be removed when you save.';
  if (typed) return 'The new key will replace the saved one.';
  if (item.configured) {
    const source =
      item.source === 'env' ? ' from the server environment' : '';
    return `Saved ${item.hint}${source}. Leave empty to keep it.`;
  }
  return `Paste your ${item.label} API key.`;
}

export default function SettingsPage() {
  const { get, put } = useFetchClient();
  const notification = useNotification();
  const toggleNotification =
    notification?.toggleNotification || notification;

  const [settings, setSettings] = useState(null);
  const [provider, setProvider] = useState('');
  const [model, setModel] = useState('');
  const [voice, setVoice] = useState('');
  const [contentTypes, setContentTypes] = useState([]);
  const [keys, setKeys] = useState({});
  const [clearKeys, setClearKeys] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const applySettings = (data) => {
    const next = setSettingsCache(data);
    setSettings(next);
    setProvider(next.provider || '');
    setModel(next.model || '');
    setVoice(next.voice || '');
    setContentTypes(next.contentTypes || []);
    setKeys({});
    setClearKeys([]);
  };

  useEffect(() => {
    get(`/${PLUGIN_ID}/settings`)
      .then((response) => {
        applySettings(response.data || response);
      })
      .catch((err) => {
        setError(err?.message || 'Could not load AI settings');
      });
  }, [get]);

  const selected = settings?.providers?.find((item) => item.id === provider);
  const models = modelChoices(selected?.models || [], model);

  const setKey = (id, value) => {
    setKeys((current) => ({ ...current, [id]: value }));
    setClearKeys((current) => current.filter((item) => item !== id));
  };

  const removeKey = (id) => {
    setKeys((current) => ({ ...current, [id]: '' }));
    setClearKeys((current) =>
      current.includes(id) ? current : [...current, id],
    );
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const nextKeys = {};
      for (const [id, value] of Object.entries(keys)) {
        if (value.trim()) nextKeys[id] = value.trim();
      }
      const response = await put(`/${PLUGIN_ID}/settings`, {
        provider,
        model,
        voice,
        keys: nextKeys,
        clearKeys,
        contentTypes: contentTypes.map((item) => ({
          uid: item.uid,
          enabled: item.enabled,
          excluded: (item.fields || [])
            .filter((field) => !field.included)
            .map((field) => field.path),
          searchEnabled: Boolean(item.searchEnabled),
          searchExcluded: (item.searchFields || [])
            .filter((field) => !field.included)
            .map((field) => field.path),
        })),
      });
      applySettings(response.data || response);
      notify(toggleNotification, 'success', 'AI settings saved');
    } catch (err) {
      const message =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Could not save settings';
      setError(message);
      notify(toggleNotification, 'warning', message);
    } finally {
      setSaving(false);
    }
  };

  const setTypeEnabled = (uid, enabled) => {
    setContentTypes((current) =>
      current.map((item) => (item.uid === uid ? { ...item, enabled } : item)),
    );
  };

  const setFieldIncluded = (uid, path, included) => {
    setContentTypes((current) =>
      current.map((item) =>
        item.uid === uid
          ? {
              ...item,
              fields: (item.fields || []).map((field) =>
                field.path === path ? { ...field, included } : field,
              ),
            }
          : item,
      ),
    );
  };

  const capabilityLabel = (item) => {
    const parts = [];
    if (item.capabilities?.writing) parts.push('Writing');
    if (item.capabilities?.titles) parts.push('Titles');
    if (item.capabilities?.seo) parts.push('SEO');
    if (item.capabilities?.images) parts.push('Images');
    if (item.capabilities?.dates) parts.push('Dates');
    if (item.capabilities?.create) parts.push('Create');
    if (item.capabilities?.alt) parts.push('Alt text');
    return parts.join(' · ') || 'No fillable fields yet';
  };

  const onProviderChange = (value) => {
    const next = String(value);
    setProvider(next);
    const nextModels = modelChoices(
      settings?.providers?.find((item) => item.id === next)?.models || [],
    );
    if (!nextModels.some((item) => item.id === model)) {
      setModel(nextModels[0]?.id || '');
    }
  };

  return (
    <Page.Main>
      <Layouts.Header
        title="AI Assistant"
        subtitle="Choose the model, brand voice, and which content types the assistant can edit."
      />
      <Layouts.Content>
        {!settings ? (
          <Typography>Loading…</Typography>
        ) : (
          <Flex direction="column" alignItems="stretch" gap={6}>
            {error && (
              <Alert
                closeLabel="Close"
                variant="danger"
                onClose={() => setError('')}
              >
                {error}
              </Alert>
            )}

            <Card>
              <Flex direction="column" alignItems="stretch" gap={6}>
                <Flex direction="column" alignItems="stretch" gap={3}>
                <Typography variant="delta">Default model</Typography>
                <Typography variant="pi" textColor="neutral600">
                  Used when an editor opens the assistant. They can switch to
                  any model whose provider has an API key without changing this
                  default.
                </Typography>
                <Flex gap={4} wrap="wrap">
                  <Box style={{ minWidth: 220, flex: 1 }}>
                    <Field.Root name="ai-provider">
                      <Field.Label>Provider</Field.Label>
                      <SingleSelect
                        value={provider}
                        placeholder="Select a provider"
                        onChange={onProviderChange}
                      >
                        {settings.providers.map((item) => (
                          <SingleSelectOption key={item.id} value={item.id}>
                            {item.label}
                            {item.configured ? '' : ' — add a key below'}
                          </SingleSelectOption>
                        ))}
                      </SingleSelect>
                    </Field.Root>
                  </Box>
                  <Box style={{ minWidth: 220, flex: 1 }}>
                    <Field.Root name="ai-model">
                      <Field.Label>Model</Field.Label>
                      <SingleSelect
                        value={model}
                        placeholder="Select a model"
                        disabled={!provider}
                        onChange={(value) => setModel(String(value))}
                      >
                        {models.map((item) => (
                          <SingleSelectOption key={item.id} value={item.id}>
                            {item.label}
                          </SingleSelectOption>
                        ))}
                      </SingleSelect>
                    </Field.Root>
                  </Box>
                </Flex>
              </Flex>

              <Divider />

              <Flex direction="column" alignItems="stretch" gap={4}>
                <Typography variant="delta">API keys</Typography>
                <Typography variant="pi" textColor="neutral600">
                  You only need a key for the provider you selected. Keys are
                  encrypted with ENCRYPTION_KEY (or APP_KEYS) and never shown
                  in full after saving. Rotating that secret makes saved keys
                  unreadable.
                </Typography>

                {settings.providers.map((item) => {
                  const removing = clearKeys.includes(item.id);
                  const typed = Boolean(keys[item.id]?.trim());

                  return (
                    <Field.Root
                      key={item.id}
                      name={`${item.id}-key`}
                      hint={keyHint(item, removing, typed)}
                    >
                      <Field.Label>{item.label} API key</Field.Label>
                      <Flex gap={2} alignItems="flex-end">
                        <Box style={{ flex: 1 }}>
                          <TextInput
                            type="password"
                            value={keys[item.id] || ''}
                            placeholder={
                              item.configured && !removing
                                ? item.hint
                                : `Paste ${item.label} API key`
                            }
                            onChange={(event) =>
                              setKey(item.id, inputValue(event))
                            }
                          />
                        </Box>
                        {item.configured && !removing && (
                          <Button
                            variant="tertiary"
                            onClick={() => removeKey(item.id)}
                          >
                            Remove
                          </Button>
                        )}
                      </Flex>
                      <Field.Hint />
                    </Field.Root>
                  );
                })}
              </Flex>

              <Divider />

              <Flex direction="column" alignItems="stretch" gap={3}>
                <Typography variant="delta">Brand voice</Typography>
                <Typography variant="pi" textColor="neutral600">
                  This prompt is sent with every generation. Keep it factual and
                  specific to the site. Editors pick the output language in the
                  side panel; that choice overrides any language written here.
                </Typography>
                <Field.Root name="ai-voice">
                  <Field.Label>System prompt</Field.Label>
                  <Textarea
                    value={voice}
                    onChange={(event) => setVoice(inputValue(event))}
                  />
                </Field.Root>
              </Flex>

              <Divider />

              <DocumentParsingNote parsers={settings.parsers} />
              </Flex>
            </Card>

            <Card>
              <Flex direction="column" alignItems="stretch" gap={4}>
                <Typography variant="delta">Content types</Typography>
                <Typography variant="pi" textColor="neutral600">
                  Enable a type to show the side panel. The assistant fills the
                  text and date fields of that type. Uncheck a field to exclude
                  it. Image fields are not sent to the model: if checked, Generate
                  all / From source and Create with AI upload the first image from
                  a URL or document. In the side panel, apply the preview to put
                  that image into the draft. Create with AI only lists types whose
                  required fields can be generated.
                </Typography>

                {contentTypes.map((item) => (
                  <Box
                    key={item.uid}
                    padding={4}
                    background="neutral100"
                    hasRadius
                    borderColor="neutral200"
                  >
                    <Flex direction="column" alignItems="stretch" gap={3}>
                      <Flex
                        alignItems="flex-start"
                        justifyContent="space-between"
                        gap={3}
                        wrap="wrap"
                      >
                        <Flex gap={3} alignItems="center">
                          <Checkbox
                            checked={Boolean(item.enabled)}
                            onCheckedChange={(value) =>
                              setTypeEnabled(item.uid, value === true)
                            }
                          />
                          <Flex direction="column" alignItems="stretch" gap={1}>
                            <Typography fontWeight="bold">
                              {item.label}
                            </Typography>
                            <Typography variant="pi" textColor="neutral600">
                              {item.kind === 'singleType'
                                ? 'Single type'
                                : 'Collection type'}
                              {' · '}
                              {capabilityLabel(item)}
                            </Typography>
                          </Flex>
                        </Flex>
                      </Flex>

                      {item.enabled && (
                        <Flex direction="column" alignItems="stretch" gap={2}>
                          {(item.fields || []).map((field) => (
                            <Flex key={field.path} gap={2} alignItems="center">
                              <Checkbox
                                checked={Boolean(field.included)}
                                onCheckedChange={(value) =>
                                  setFieldIncluded(
                                    item.uid,
                                    field.path,
                                    value === true,
                                  )
                                }
                              />
                              <Typography variant="pi">
                                {field.label}
                                {field.group ? ` · ${field.group}` : ''}
                                {field.kind === 'media' ? ' · image' : ''}
                                {field.kind === 'date' ? ' · date' : ''}
                                <Typography
                                  tag="span"
                                  variant="pi"
                                  textColor="neutral500"
                                >
                                  {` (${field.path})`}
                                </Typography>
                              </Typography>
                            </Flex>
                          ))}
                          {item.locked?.length > 0 && (
                            <Typography variant="pi" textColor="neutral500">
                              Skipped automatically:{' '}
                              {item.locked
                                .map((entry) => `${entry.path} (${entry.reason})`)
                                .join(', ')}
                              .
                            </Typography>
                          )}
                        </Flex>
                      )}

                      {item.enabled &&
                        item.kind === 'collectionType' &&
                        !item.capabilities?.create &&
                        item.createBlockers?.length > 0 && (
                          <Typography variant="pi" textColor="neutral600">
                            Create with AI cannot create this type yet. Required
                            fields it cannot fill: {item.createBlockers.join(', ')}.
                            The side panel still works on existing entries.
                          </Typography>
                        )}
                    </Flex>
                  </Box>
                ))}
              </Flex>
            </Card>

            <Flex>
              <Button onClick={save} loading={saving}>
                Save
              </Button>
            </Flex>
          </Flex>
        )}
      </Layouts.Content>
    </Page.Main>
  );
}
