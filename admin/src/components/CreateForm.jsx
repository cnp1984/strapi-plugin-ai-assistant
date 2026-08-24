import {
  Alert,
  Button,
  Field,
  Flex,
  SingleSelect,
  SingleSelectOption,
  Textarea,
  Typography,
} from '@strapi/design-system';
import { useFetchClient, useNotification } from '@strapi/strapi/admin';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { PLUGIN_ID } from '../pluginId';
import { withDocument } from '../utils/document';
import { pickLocaleCode } from '../utils/locales';
import {
  parseChoice,
  rememberChoice,
  resolveChoice,
} from '../utils/models';
import { setSettingsCache } from '../utils/settingsCache';
import { FullWidthFields } from './FullWidthFields';
import { LocaleSelect } from './LocaleSelect';
import { ModelSelect } from './ModelSelect';
import { SourceFields } from './SourceFields';

function notify(toggleNotification, type, message) {
  if (typeof toggleNotification !== 'function') return;
  toggleNotification({ type, message });
}

function inputValue(event) {
  return typeof event === 'string' ? event : event?.target?.value || '';
}

export function CreateForm({ compact = false }) {
  const { get, post } = useFetchClient();
  const navigate = useNavigate();
  const notification = useNotification();
  const toggleNotification =
    notification?.toggleNotification || notification;

  const [types, setTypes] = useState([]);
  const [blocked, setBlocked] = useState([]);
  const [ready, setReady] = useState(false);
  const [uid, setUid] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [file, setFile] = useState(null);
  const [fidelity, setFidelity] = useState('rewrite');
  const [brief, setBrief] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [choice, setChoice] = useState('');
  const [locale, setLocale] = useState('');
  const [settings, setSettings] = useState(null);

  useEffect(() => {
    get(`/${PLUGIN_ID}/settings`)
      .then((response) => {
        const data = setSettingsCache(response.data || response);
        setSettings(data);
        setChoice(resolveChoice(data));
        setLocale((current) => pickLocaleCode(data.locales || [], current));
        const items = (data.contentTypes || []).filter(
          (item) => item.enabled && item.kind === 'collectionType',
        );
        const creatable = items.filter((item) => item.capabilities?.create);
        setTypes(creatable);
        setBlocked(items.filter((item) => !item.capabilities?.create));
        setReady(true);
        setUid((current) => {
          if (current && creatable.some((item) => item.uid === current)) {
            return current;
          }
          return creatable[0]?.uid || '';
        });
      })
      .catch((err) => {
        setError(err?.message || 'Could not load content types');
        setReady(true);
      });
  }, [get]);

  const { provider, model } = parseChoice(choice);

  const onChoice = (value) => {
    setChoice(value);
    rememberChoice(value);
  };

  const submit = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await post(
        `/${PLUGIN_ID}/create`,
        withDocument(
          {
            uid,
            brief,
            sourceUrl,
            fidelity,
            provider,
            model,
            locale: pickLocaleCode(settings?.locales || [], locale),
          },
          file,
        ),
      );
      const payload = response.data || response;
      if (payload?.error?.message) {
        throw new Error(payload.error.message);
      }
      if (!payload?.path) {
        throw new Error('The draft was created but the editor path is missing.');
      }
      notify(toggleNotification, 'success', 'Draft created. Opening the editor.');
      navigate(payload.path);
    } catch (err) {
      const message =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Could not create the draft';
      setError(message);
      notify(toggleNotification, 'warning', message);
    } finally {
      setLoading(false);
    }
  };

  if (!ready) {
    return (
      <Typography variant="pi" textColor="neutral600">
        Loading content types…
      </Typography>
    );
  }

  return (
    <FullWidthFields direction="column" alignItems="stretch" gap={compact ? 3 : 4} width="100%">
      {error && (
        <Alert closeLabel="Close" variant="danger" onClose={() => setError('')}>
          {error}
        </Alert>
      )}

      {!types.length ? (
        <Typography variant="pi" textColor="neutral600">
          No content types are enabled for Create with AI. Open Settings → AI
          Assistant and enable a collection type whose required fields can be
          generated.
        </Typography>
      ) : null}

      {types.length ? (
        <>
          <Field.Root name="ai-create-kind">
            <Field.Label>Create</Field.Label>
            <SingleSelect value={uid} onChange={(value) => setUid(String(value))}>
              {types.map((item) => (
                <SingleSelectOption key={item.uid} value={item.uid}>
                  {item.label}
                </SingleSelectOption>
              ))}
            </SingleSelect>
          </Field.Root>

          <ModelSelect
            settings={settings}
            value={choice}
            onChange={onChoice}
            disabled={loading}
          />

          <LocaleSelect
            locales={settings?.locales || []}
            value={locale}
            onChange={setLocale}
            disabled={loading}
          />

          <SourceFields
            compact={compact}
            url={sourceUrl}
            onUrl={setSourceUrl}
            file={file}
            onFile={setFile}
            fidelity={fidelity}
            onFidelity={setFidelity}
            disabled={loading}
          />

          <Field.Root name="ai-create-brief">
            <Field.Label>{compact ? 'Title or notes' : 'Title or brief'}</Field.Label>
            <Textarea
              placeholder="A new installation in Norway…"
              value={brief}
              disabled={loading}
              onChange={(event) => setBrief(inputValue(event))}
            />
          </Field.Root>

          <Flex>
            <Button onClick={submit} loading={loading} disabled={loading || !uid || !provider}>
              Create draft
            </Button>
          </Flex>
        </>
      ) : null}

      {blocked.length > 0 && (
        <Typography variant="pi" textColor="neutral600">
          Enabled but not listed because required fields cannot be generated:{' '}
          {blocked
            .map(
              (item) =>
                `${item.label}${
                  item.createBlockers?.length
                    ? ` (${item.createBlockers.join(', ')})`
                    : ''
                }`,
            )
            .join('; ')}
          .
        </Typography>
      )}
    </FullWidthFields>
  );
}
