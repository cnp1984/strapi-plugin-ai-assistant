import {
  Field,
  Flex,
  SingleSelect,
  SingleSelectOption,
  TextInput,
  Typography,
} from '@strapi/design-system';

function inputValue(event) {
  return typeof event === 'string' ? event : event?.target?.value || '';
}

function fidelityHint(fidelity) {
  if (fidelity === 'strict') {
    return 'Keeps the document wording. Only maps it into the CMS fields.';
  }
  if (fidelity === 'proofread') {
    return 'Keeps the document wording and meaning. Only fixes typos, spelling, punctuation, and broken line breaks.';
  }
  return 'Uses the document as source and rewrites in the site voice.';
}

export function SourceFields({
  compact = false,
  url,
  onUrl,
  file,
  onFile,
  fidelity,
  onFidelity,
  disabled = false,
}) {
  const hasSource = Boolean(url || file);
  const fileLabel = file?.name || 'No file selected';

  return (
    <>
      <Field.Root
        name="ai-source-url"
        hint="Public article, or a Google Doc shared with anyone with the link."
      >
        <Field.Label>From URL</Field.Label>
        <TextInput
          type="url"
          placeholder="https://"
          value={url}
          disabled={disabled}
          onChange={(event) => onUrl(inputValue(event))}
        />
        <Field.Hint />
      </Field.Root>

      <Field.Root
        name="ai-source-file"
        hint="PDF, Word (.docx), or text. From Google Docs: File → Download → .docx or .pdf."
      >
        <Field.Label>From document</Field.Label>
        <Flex direction="column" alignItems="stretch" gap={2}>
          <input
            type="file"
            accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
            disabled={disabled}
            onChange={(event) => onFile(event.target.files?.[0] || null)}
            style={{ width: '100%' }}
          />
          <Typography variant="pi" textColor="neutral600">
            {fileLabel}
            {file ? ' · click again to replace' : ''}
          </Typography>
        </Flex>
        <Field.Hint />
      </Field.Root>

      {hasSource && (
        <Field.Root
          name="ai-fidelity"
          hint={fidelityHint(fidelity)}
        >
          <Field.Label>{compact ? 'Mode' : 'Document mode'}</Field.Label>
          <SingleSelect
            value={fidelity}
            disabled={disabled}
            onChange={(value) => onFidelity(String(value))}
          >
            <SingleSelectOption value="rewrite">
              Rewrite - adapt to the site voice
            </SingleSelectOption>
            <SingleSelectOption value="proofread">
              Proofread - keep wording, fix typos
            </SingleSelectOption>
            <SingleSelectOption value="strict">
              Strict — keep the document wording
            </SingleSelectOption>
          </SingleSelect>
          <Field.Hint />
        </Field.Root>
      )}
    </>
  );
}
