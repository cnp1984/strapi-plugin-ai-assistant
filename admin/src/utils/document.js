export const MAX_DOCUMENT_BYTES = 6_000_000;

export function withDocument(payload, file) {
  if (!file) return payload;
  if (file.size > MAX_DOCUMENT_BYTES) {
    throw new Error('That file is too large. Use a document under 6 MB.');
  }
  const form = new FormData();
  form.append('payload', JSON.stringify(payload));
  form.append('document', file);
  return form;
}
