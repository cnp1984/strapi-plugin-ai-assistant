import {
  Alert,
  Box,
  Button,
  Field,
  Flex,
  SingleSelect,
  SingleSelectOption,
  Textarea,
  Typography,
} from '@strapi/design-system';
import {
  unstable_useContentManagerContext as useContentManagerContext,
  useFetchClient,
  useNotification,
} from '@strapi/strapi/admin';
import { useEffect, useMemo, useState } from 'react';

import { PLUGIN_ID } from '../pluginId';
import { FullWidthFields } from './FullWidthFields';
import { ModelSelect } from './ModelSelect';
import { SourceFields } from './SourceFields';
import {
  applyResult,
  capabilities,
  mediaPreviews,
  previewLines,
  typeConfig,
} from '../utils/fields';
import { withDocument } from '../utils/document';
import {
  parseChoice,
  rememberChoice,
  resolveChoice,
} from '../utils/models';
import { getSettingsCache, setSettingsCache } from '../utils/settingsCache';

const ACTIONS = [
  { id: 'all', label: 'Generate all', needs: 'compose', primary: true },
  { id: 'fromUrl', label: 'From source', needs: 'titles' },
  { id: 'seo', label: 'Write SEO', needs: 'seo' },
  { id: 'draft', label: 'Draft', needs: 'writing' },
  { id: 'improve', label: 'Improve', needs: 'writing' },
  { id: 'shorten', label: 'Shorten', needs: 'writing' },
  { id: 'titles', label: 'Titles', needs: 'titles' },
  { id: 'alt', label: 'Alt text', needs: 'alt' },
];

function notify(toggleNotification, type, message) {
  if (typeof toggleNotification !== 'function') return;
  toggleNotification({ type, message });
}

function inputValue(event) {
  return typeof event === 'string' ? event : event?.target?.value || '';
}

function localeFromLocation() {
  try {
    return new URLSearchParams(window.location.search).get('locale') || '';
  } catch {
    return '';
  }
}

function AssistantBody({ model, documentId, locale: localeProp }) {
  const ctx = useContentManagerContext();
  const { form } = ctx;
  const { get, post, put } = useFetchClient();
  const notification = useNotification();
  const toggleNotification =
    notification?.toggleNotification || notification;

  const values = form?.values || {};
  const [brief, setBrief] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [file, setFile] = useState(null);
  const [fidelity, setFidelity] = useState('rewrite');
  const [settings, setSettings] = useState(getSettingsCache);
  const [loadingAction, setLoadingAction] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [targetLocale, setTargetLocale] = useState('');
  const [choice, setChoice] = useState(() => resolveChoice(getSettingsCache()));

  useEffect(() => {
    let cancelled = false;
    get(`/${PLUGIN_ID}/settings`)
      .then((response) => {
        if (!cancelled) {
          const data = setSettingsCache(response.data || response);
          setSettings(data);
          setChoice(resolveChoice(data));
        }
      })
      .catch(() => {
        if (!cancelled) setSettings({ available: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [get]);

  const type = typeConfig(settings, model);
  const caps = useMemo(() => capabilities(type, values), [type, values]);
  const visibleActions = ACTIONS.filter((item) => caps[item.needs]);
  const locales = settings?.locales || [];
  const currentLocale =
    localeProp ||
    localeFromLocation() ||
    locales.find((item) => item.isDefault)?.code ||
    '';
  const otherLocales = locales.filter((item) => item.code !== currentLocale);
  const entryId = documentId || ctx.id;
  const canTranslate = Boolean(
    type?.localized && entryId && otherLocales.length && !ctx.isCreatingEntry,
  );

  useEffect(() => {
    setTargetLocale((current) => {
      if (current && otherLocales.some((item) => item.code === current)) {
        return current;
      }
      return otherLocales[0]?.code || '';
    });
  }, [currentLocale, otherLocales.map((item) => item.code).join(',')]);

  const { provider: llmProvider, model: llmModel } = parseChoice(choice);
  const ready = Boolean(llmProvider);
  const busy = Boolean(loadingAction);

  const onChoice = (value) => {
    setChoice(value);
    rememberChoice(value);
  };

  const run = async (action) => {
    setLoadingAction(action);
    setError('');
    try {
      const response = await post(
        `/${PLUGIN_ID}/generate`,
        withDocument(
          {
            action,
            brief,
            sourceUrl,
            values,
            uid: model,
            fidelity,
            provider: llmProvider,
            model: llmModel,
          },
          file,
        ),
      );
      const payload = response.data || response;
      if (payload?.error?.message) {
        throw new Error(payload.error.message);
      }
      setPreview(payload);
    } catch (err) {
      const message =
        err?.response?.data?.error?.message ||
        err?.message ||
        'AI request failed';
      setError(message);
      notify(toggleNotification, 'warning', message);
    } finally {
      setLoadingAction('');
    }
  };

  const apply = async () => {
    if (!preview?.result) return;
    const onChange = form?.onChange;
    const setValues = form?.setValues;
    if (typeof onChange !== 'function' && typeof setValues !== 'function') {
      return;
    }

    const nextValues = applyResult(
      preview.action,
      preview.result,
      values,
      typeof onChange === 'function' ? onChange : () => {},
      null,
      preview.fields || type?.fields || [],
    );

    if (typeof setValues === 'function' && nextValues) {
      setValues(nextValues);
    }

    if (preview.result.items?.length) {
      try {
        await Promise.all(
          preview.result.items.map((item) =>
            put(`/upload/files/${item.id}`, {
              alternativeText: item.alternativeText,
            }),
          ),
        );
      } catch (err) {
        notify(
          toggleNotification,
          'warning',
          err?.message || 'Saved in the form, but Media Library update failed',
        );
      }
    }

    notify(toggleNotification, 'success', 'Applied to the draft. Review and save.');
    setPreview(null);
  };

  const translate = async (targets) => {
    if (!entryId) {
      notify(toggleNotification, 'warning', 'Save this entry first, then translate it.');
      return;
    }
    setLoadingAction('translate');
    setError('');
    try {
      const response = await post(`/${PLUGIN_ID}/translate`, {
        uid: model,
        documentId: entryId,
        sourceLocale: currentLocale,
        targets,
        values,
        provider: llmProvider,
        model: llmModel,
      });
      const payload = response.data || response;
      if (payload?.error?.message) {
        throw new Error(payload.error.message);
      }
      const names = (payload.locales || [])
        .map((item) => item.name || item.code)
        .join(', ');
      notify(
        toggleNotification,
        'success',
        names
          ? `Translated to ${names} (drafts). Open them from the locale switcher.`
          : 'Translation saved as drafts.',
      );
    } catch (err) {
      const message =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Translation failed';
      setError(message);
      notify(toggleNotification, 'warning', message);
    } finally {
      setLoadingAction('');
    }
  };

  if (settings && !type?.enabled) return null;

  return (
    <FullWidthFields direction="column" alignItems="stretch" gap={3} width="100%">
      <ModelSelect
        settings={settings}
        value={choice}
        onChange={onChoice}
        disabled={busy}
      />

      {!ready && (
        <Typography variant="pi" textColor="neutral600">
          No API key configured. Add one in Settings → AI Assistant.
        </Typography>
      )}

      {(caps.writing || caps.titles) && (
        <SourceFields
          compact
          url={sourceUrl}
          onUrl={setSourceUrl}
          file={file}
          onFile={setFile}
          fidelity={fidelity}
          onFidelity={setFidelity}
          disabled={!ready || busy}
        />
      )}

      <Field.Root name="ai-brief">
        <Field.Label>Brief / notes</Field.Label>
        <Textarea
          placeholder="Optional notes for the model"
          value={brief}
          disabled={!ready || busy}
          onChange={(event) => setBrief(inputValue(event))}
        />
      </Field.Root>

      <Flex wrap="wrap" gap={2}>
        {visibleActions.map((item) => (
          <Button
            key={item.id}
            size="S"
            variant={item.primary ? 'default' : 'secondary'}
            disabled={
              !ready ||
              busy ||
              (item.id === 'fromUrl' && !sourceUrl && !file)
            }
            loading={loadingAction === item.id}
            onClick={() => run(item.id)}
          >
            {item.label}
          </Button>
        ))}
      </Flex>

      {canTranslate && (
        <Flex direction="column" alignItems="stretch" gap={2}>
          <Typography variant="sigma" textColor="neutral600">
            Translate
          </Typography>
          <Typography variant="pi" textColor="neutral600">
            Uses the current form, including unsaved edits. Other locales are
            saved as drafts. Media and dates are copied, not rewritten.
          </Typography>
          <Flex wrap="wrap" gap={2} alignItems="flex-end">
            {otherLocales.length > 1 && (
              <Field.Root name="ai-translate-locale">
                <Field.Label>Language</Field.Label>
                <SingleSelect
                  value={targetLocale}
                  onChange={(value) => setTargetLocale(String(value))}
                  disabled={!ready || busy}
                >
                  {otherLocales.map((item) => (
                    <SingleSelectOption key={item.code} value={item.code}>
                      {item.name}
                    </SingleSelectOption>
                  ))}
                </SingleSelect>
              </Field.Root>
            )}
            <Button
              size="S"
              variant="secondary"
              disabled={!ready || busy || (!targetLocale && otherLocales.length > 1)}
              loading={loadingAction === 'translate'}
              onClick={() =>
                translate(
                  otherLocales.length === 1
                    ? [otherLocales[0].code]
                    : [targetLocale],
                )
              }
            >
              {otherLocales.length === 1
                ? `Translate to ${otherLocales[0].name}`
                : 'Translate'}
            </Button>
            {otherLocales.length > 1 && (
              <Button
                size="S"
                variant="tertiary"
                disabled={!ready || busy}
                loading={loadingAction === 'translate'}
                onClick={() => translate(['*'])}
              >
                Translate to all
              </Button>
            )}
          </Flex>
        </Flex>
      )}

      {error && (
        <Alert closeLabel="Close" variant="danger" onClose={() => setError('')}>
          {error}
        </Alert>
      )}

      {preview?.result && (
        <Box
          padding={3}
          background="neutral100"
          hasRadius
          borderColor="neutral200"
        >
          <Flex direction="column" alignItems="stretch" gap={2}>
            <Typography variant="sigma" textColor="neutral600">
              Preview · {preview.action}
              {preview.model ? ` · ${preview.model}` : ''}
            </Typography>
            {previewLines(
              preview.action,
              preview.result,
              preview.source,
              preview.fields || type?.fields || [],
            ).map(
              ([label, text]) => (
                <Box key={label}>
                  <Typography variant="pi" fontWeight="bold">
                    {label}
                  </Typography>
                  <Typography
                    tag="p"
                    variant="pi"
                    textColor="neutral800"
                    style={{ whiteSpace: 'pre-wrap' }}
                  >
                    {text}
                  </Typography>
                </Box>
              ),
            )}
            {mediaPreviews(preview.result).map(({ path, file }) => (
              <Box key={path}>
                <img
                  src={file.url}
                  alt={file.alternativeText || file.name || ''}
                  style={{
                    display: 'block',
                    maxWidth: '100%',
                    maxHeight: 160,
                    objectFit: 'cover',
                    borderRadius: 4,
                  }}
                />
              </Box>
            ))}
            <Flex gap={2}>
              <Button size="S" onClick={apply}>
                Apply to draft
              </Button>
              <Button
                size="S"
                variant="tertiary"
                onClick={() => setPreview(null)}
              >
                Dismiss
              </Button>
            </Flex>
          </Flex>
        </Box>
      )}
    </FullWidthFields>
  );
}

export function AssistantPanel(props) {
  const cached = getSettingsCache();
  if (cached && !typeConfig(cached, props.model)?.enabled) return null;

  return {
    title: 'AI Assistant',
    content: (
      <AssistantBody
        model={props.model}
        documentId={props.documentId}
        locale={props.document?.locale}
      />
    ),
  };
}
