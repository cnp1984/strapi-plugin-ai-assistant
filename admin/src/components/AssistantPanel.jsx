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
  unstable_useDocument,
  useFetchClient,
  useNotification,
  useQueryParams,
} from '@strapi/strapi/admin';
import { useEffect, useMemo, useState } from 'react';

import { PLUGIN_ID } from '../pluginId';
import { FullWidthFields } from './FullWidthFields';
import { LocaleSelect } from './LocaleSelect';
import { ModelSelect } from './ModelSelect';
import { SourceFields } from './SourceFields';
import {
  applyResult,
  capabilities,
  mediaPreviews,
  previewLines,
  syncAppliedFields,
  typeConfig,
} from '../utils/fields';
import { withDocument } from '../utils/document';
import { pickLocaleCode } from '../utils/locales';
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
    const params = new URLSearchParams(window.location.search);
    return (
      params.get('plugins[i18n][locale]') ||
      params.get('locale') ||
      ''
    );
  } catch {
    return '';
  }
}

/** Same shape useDoc sends to getDocument, so refetch updates the locale switcher. */
function documentParams(query) {
  if (!query || typeof query !== 'object') return query;
  const fromPlugins = Object.values(query.plugins || {}).reduce((acc, current) => {
    if (current && typeof current === 'object') Object.assign(acc, current);
    return acc;
  }, {});
  const { plugins: _plugins, ...rest } = query;
  return { ...rest, ...fromPlugins };
}

function AssistantBody({ model, documentId, locale: localeProp }) {
  const ctx = useContentManagerContext();
  const { form } = ctx;
  const { get, post, put } = useFetchClient();
  const notification = useNotification();
  const toggleNotification =
    notification?.toggleNotification || notification;
  const [{ query }] = useQueryParams();
  const docParams = useMemo(() => documentParams(query), [query]);
  const sourceDocumentId = documentId || ctx.id;
  const { refetch } = unstable_useDocument(
    {
      documentId: sourceDocumentId,
      model,
      collectionType: ctx.collectionType,
      params: docParams,
    },
    { skip: !sourceDocumentId || ctx.isCreatingEntry },
  );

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
  const [generateLocale, setGenerateLocale] = useState(() =>
    pickLocaleCode(getSettingsCache()?.locales || []),
  );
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
    values?.locale ||
    localeFromLocation() ||
    locales.find((item) => item.isDefault)?.code ||
    '';
  const otherLocales = locales.filter((item) => item.code !== currentLocale);
  const entryId =
    documentId ||
    values?.documentId ||
    ctx.document?.documentId ||
    ctx.id;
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

  useEffect(() => {
    setGenerateLocale((current) => pickLocaleCode(locales, current));
  }, [locales.map((item) => item.code).join(',')]);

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
            locale: generateLocale || pickLocaleCode(locales),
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

    const applied = applyResult(
      preview.action,
      preview.result,
      values,
      typeof onChange === 'function' ? onChange : () => {},
      null,
      preview.fields || type?.fields || [],
    );
    const nextValues = applied?.values;
    const entries = applied?.entries || [];

    if (typeof setValues === 'function' && nextValues) {
      setValues(nextValues);
    }

    const replay = () => syncAppliedFields(entries);
    replay();
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(replay);
      window.setTimeout(replay, 50);
      window.setTimeout(replay, 200);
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

  const translate = async (targets, actionId = 'translate') => {
    if (!entryId) {
      notify(toggleNotification, 'warning', 'Save this entry first, then translate it.');
      return;
    }
    setLoadingAction(actionId);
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
      try {
        await refetch();
      } catch {
        // Locale switcher may stay stale until the editor is reopened.
      }
      notify(
        toggleNotification,
        'success',
        names
          ? `Translated to ${names} (drafts of this entry). Open them from the locale switcher.`
          : 'Translation saved as linked drafts.',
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

      <LocaleSelect
        locales={locales}
        value={generateLocale}
        onChange={setGenerateLocale}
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
            saved as drafts of this same entry, linked as translations. Media
            and dates are copied, not rewritten.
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
                  'translate',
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
                loading={loadingAction === 'translate-all'}
                onClick={() => translate(['*'], 'translate-all')}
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
              {preview.language ? ` · ${preview.language}` : ''}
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
        documentId={props.documentId || props.document?.documentId}
        locale={props.document?.locale}
      />
    ),
  };
}
