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
  Toggle,
  Typography,
} from '@strapi/design-system';
import { Layouts, Page, useFetchClient, useNotification } from '@strapi/strapi/admin';
import { useCallback, useEffect, useRef, useState } from 'react';

import { PLUGIN_ID } from '../pluginId';
import { setSettingsCache } from '../utils/settingsCache';

function notify(toggleNotification, type, message) {
  if (typeof toggleNotification !== 'function') return;
  toggleNotification({ type, message });
}

function Card({ children }) {
  return (
    <Box background="neutral0" padding={6} shadow="filterShadow" hasRadius>
      {children}
    </Box>
  );
}

const TOLERANCE_LABELS = {
  strict: 'Strict — only strong matches (~0.75)',
  normal: 'Normal — balanced (~0.60)',
  loose: 'Loose — include weaker matches (~0.45)',
};

export default function SearchSettingsPage() {
  const { get, put, post } = useFetchClient();
  const notification = useNotification();
  const toggleNotification = notification?.toggleNotification || notification;

  const [settings, setSettings] = useState(null);
  const [enabled, setEnabled] = useState(false);
  const [embeddingProvider, setEmbeddingProvider] = useState('');
  const [embeddingModel, setEmbeddingModel] = useState('');
  const [tolerance, setTolerance] = useState('normal');
  const [rewriteQuery, setRewriteQuery] = useState(false);
  const [answerQuery, setAnswerQuery] = useState(false);
  const [contentTypes, setContentTypes] = useState([]);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const pollRef = useRef(null);

  const applyResponse = useCallback((data) => {
    const next = setSettingsCache(data);
    setSettings(next);
    setEnabled(Boolean(next?.search?.enabled));
    setEmbeddingProvider(next?.search?.embeddingProvider || '');
    setEmbeddingModel(next?.search?.embeddingModel || '');
    setTolerance(next?.search?.tolerance || 'normal');
    setRewriteQuery(Boolean(next?.search?.rewriteQuery));
    setAnswerQuery(Boolean(next?.search?.answerQuery));
    setContentTypes(next?.contentTypes || []);
    setStatus(next?.searchStatus || null);
  }, []);

  useEffect(() => {
    get(`/${PLUGIN_ID}/settings`)
      .then((response) => applyResponse(response.data || response))
      .catch((err) => setError(err?.message || 'Could not load AI settings'));
  }, [get, applyResponse]);

  const refreshStatus = useCallback(async () => {
    try {
      const response = await get(`/${PLUGIN_ID}/search/status`);
      setStatus(response.data || response);
    } catch {
      /* ignore */
    }
  }, [get]);

  useEffect(() => {
    if (!status?.running && !status?.pending) return undefined;
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(refreshStatus, 2500);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = null;
    };
  }, [status?.running, status?.pending, refreshStatus]);

  const setTypeSearchEnabled = (uid, value) => {
    setContentTypes((current) =>
      current.map((item) =>
        item.uid === uid ? { ...item, searchEnabled: value } : item,
      ),
    );
  };

  const setSearchFieldIncluded = (uid, path, included) => {
    setContentTypes((current) =>
      current.map((item) =>
        item.uid === uid
          ? {
              ...item,
              searchFields: (item.searchFields || []).map((field) =>
                field.path === path ? { ...field, included } : field,
              ),
            }
          : item,
      ),
    );
  };

  const supportedProviders = (settings?.search?.providers || []).filter(
    (item) => item.configured,
  );
  const providerModels =
    (settings?.search?.providers || []).find(
      (item) => item.id === embeddingProvider,
    )?.models || [];

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const response = await put(`/${PLUGIN_ID}/settings`, {
        search: {
          enabled,
          embeddingProvider,
          embeddingModel,
          tolerance,
          rewriteQuery,
          answerQuery,
        },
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
      applyResponse(response.data || response);
      notify(toggleNotification, 'success', 'Search settings saved');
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

  const runReindex = async (uid) => {
    try {
      const response = await post(`/${PLUGIN_ID}/search/reindex`, uid ? { uid } : {});
      setStatus(response.data || response);
      notify(
        toggleNotification,
        'info',
        uid ? `Reindex queued for ${uid}` : 'Reindex queued',
      );
    } catch (err) {
      const message =
        err?.response?.data?.error?.message || err?.message || 'Reindex failed';
      notify(toggleNotification, 'warning', message);
    }
  };

  const canEnable = supportedProviders.length > 0;
  const canRewrite = Boolean(settings?.search?.canRewrite);
  const canAnswer = Boolean(settings?.search?.canAnswer);

  return (
    <Page.Main>
      <Layouts.Header
        title="AI Assistant — Search"
        subtitle="Semantic search endpoint powered by embeddings."
      />

      <Layouts.Content>
        {error && (
          <Box paddingBottom={4}>
            <Alert variant="danger" title="Error">
              {error}
            </Alert>
          </Box>
        )}

        {!settings ? (
          <Typography>Loading…</Typography>
        ) : (
          <Flex direction="column" alignItems="stretch" gap={6}>
            <Card>
              <Flex direction="column" alignItems="stretch" gap={4}>
                <Typography variant="delta">General</Typography>
                <Typography variant="pi" textColor="neutral600">
                  Exposes a public POST /api/ai-assistant/search endpoint. Requires
                  an OpenAI or Gemini API key (Claude does not embed). Grant the
                  route to your API token or Users &amp; Permissions role.
                </Typography>

                <Field.Root>
                  <Flex gap={3} alignItems="center">
                    <Toggle
                      checked={enabled}
                      onChange={() => setEnabled((value) => !value)}
                      disabled={!canEnable}
                      onLabel="On"
                      offLabel="Off"
                    />
                    <Typography>
                      Enable Search Assistant
                      {!canEnable ? ' (add an OpenAI or Gemini key first)' : ''}
                    </Typography>
                  </Flex>
                </Field.Root>

                <Flex gap={4} wrap="wrap">
                  <Field.Root style={{ minWidth: 220 }}>
                    <Field.Label>Embedding provider</Field.Label>
                    <SingleSelect
                      value={embeddingProvider}
                      onChange={(value) => {
                        setEmbeddingProvider(String(value));
                        const provider = (settings?.search?.providers || []).find(
                          (item) => item.id === String(value),
                        );
                        setEmbeddingModel(provider?.defaultModel || '');
                      }}
                      disabled={!canEnable}
                    >
                      {supportedProviders.map((item) => (
                        <SingleSelectOption key={item.id} value={item.id}>
                          {item.label}
                        </SingleSelectOption>
                      ))}
                    </SingleSelect>
                  </Field.Root>

                  <Field.Root style={{ minWidth: 260 }}>
                    <Field.Label>Embedding model</Field.Label>
                    <SingleSelect
                      value={embeddingModel}
                      onChange={(value) => setEmbeddingModel(String(value))}
                      disabled={!canEnable || !embeddingProvider}
                    >
                      {providerModels.map((item) => (
                        <SingleSelectOption key={item.id} value={item.id}>
                          {item.label}
                        </SingleSelectOption>
                      ))}
                    </SingleSelect>
                    <Field.Hint>
                      Changing the model reindexes everything.
                    </Field.Hint>
                  </Field.Root>

                  <Field.Root style={{ minWidth: 260 }}>
                    <Field.Label>Tolerance</Field.Label>
                    <SingleSelect
                      value={tolerance}
                      onChange={(value) => setTolerance(String(value))}
                    >
                      {Object.entries(TOLERANCE_LABELS).map(([id, label]) => (
                        <SingleSelectOption key={id} value={id}>
                          {label}
                        </SingleSelectOption>
                      ))}
                    </SingleSelect>
                  </Field.Root>
                </Flex>

                <Field.Root>
                  <Flex gap={3} alignItems="center">
                    <Toggle
                      checked={rewriteQuery}
                      onChange={() => setRewriteQuery((value) => !value)}
                      disabled={!canRewrite}
                      onLabel="On"
                      offLabel="Off"
                    />
                    <Flex direction="column" alignItems="stretch" gap={1}>
                      <Typography>Rewrite query with AI</Typography>
                      <Typography variant="pi" textColor="neutral600">
                        {canRewrite
                          ? 'Uses the chat model from Settings → AI Assistant to turn “I want to search for…” into a short phrase in the user’s language plus a second-language variant. Both are embedded. Off = embed the query as typed (after stripping obvious intent prefixes). Does not reindex.'
                          : 'Add an OpenAI, Claude, or Gemini key in Settings → AI Assistant first.'}
                      </Typography>
                    </Flex>
                  </Flex>
                </Field.Root>

                <Field.Root>
                  <Flex gap={3} alignItems="center">
                    <Toggle
                      checked={answerQuery}
                      onChange={() => setAnswerQuery((value) => !value)}
                      disabled={!canAnswer}
                      onLabel="On"
                      offLabel="Off"
                    />
                    <Flex direction="column" alignItems="stretch" gap={1}>
                      <Typography>Answer with AI</Typography>
                      <Typography variant="pi" textColor="neutral600">
                        {canAnswer
                          ? 'Uses the chat model from Settings → AI Assistant to write a short paragraph from the top search hits, in the user’s language. Ranking stays the same. Off = results only. Does not reindex.'
                          : 'Add an OpenAI, Claude, or Gemini key in Settings → AI Assistant first.'}
                      </Typography>
                    </Flex>
                  </Flex>
                </Field.Root>

                <Divider />

                <Flex direction="column" alignItems="stretch" gap={2}>
                  <Typography variant="delta">Index status</Typography>
                  <Typography variant="pi" textColor="neutral600">
                    {status?.running
                      ? `Indexing ${status.currentUid || ''} — ${status.done}/${status.total} (${status.pending} queued)`
                      : status?.pending
                        ? `Queued: ${status.pending} job(s)`
                        : 'Idle'}
                    {' · '}
                    Chunks stored: {status?.chunks ?? 0}
                    {status?.lastError ? ` · Last error: ${status.lastError}` : ''}
                  </Typography>
                  <Flex gap={2}>
                    <Button variant="secondary" onClick={() => runReindex()}>
                      Reindex all
                    </Button>
                    <Button variant="tertiary" onClick={refreshStatus}>
                      Refresh status
                    </Button>
                  </Flex>
                </Flex>
              </Flex>
            </Card>

            <Card>
              <Flex direction="column" alignItems="stretch" gap={4}>
                <Typography variant="delta">Content types</Typography>
                <Typography variant="pi" textColor="neutral600">
                  Enable a type to include it in the search index. Uncheck fields
                  you do not want indexed. Dynamic zones and repeatable components
                  index all text inside their blocks.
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
                      <Flex justifyContent="space-between" gap={3} wrap="wrap">
                        <Flex gap={3} alignItems="center">
                          <Checkbox
                            checked={Boolean(item.searchEnabled)}
                            onCheckedChange={(value) =>
                              setTypeSearchEnabled(item.uid, value === true)
                            }
                          />
                          <Flex direction="column" alignItems="stretch" gap={1}>
                            <Typography fontWeight="bold">{item.label}</Typography>
                            <Typography variant="pi" textColor="neutral600">
                              {item.uid}
                              {' · '}
                              {(item.searchFields || []).length} indexable field(s)
                            </Typography>
                          </Flex>
                        </Flex>
                        {item.searchEnabled && (
                          <Button
                            variant="tertiary"
                            onClick={() => runReindex(item.uid)}
                          >
                            Reindex this type
                          </Button>
                        )}
                      </Flex>

                      {item.searchEnabled && (
                        <Flex direction="column" alignItems="stretch" gap={2}>
                          {(item.searchFields || []).length === 0 && (
                            <Typography variant="pi" textColor="neutral500">
                              No text fields detected.
                            </Typography>
                          )}
                          {(item.searchFields || []).map((field) => (
                            <Flex key={field.path} gap={2} alignItems="center">
                              <Checkbox
                                checked={Boolean(field.included)}
                                onCheckedChange={(value) =>
                                  setSearchFieldIncluded(
                                    item.uid,
                                    field.path,
                                    value === true,
                                  )
                                }
                              />
                              <Typography variant="pi">
                                {field.label}
                                {field.group ? ` · ${field.group}` : ''}
                                {field.hint ? ` · ${field.hint}` : ''}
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
                        </Flex>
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
