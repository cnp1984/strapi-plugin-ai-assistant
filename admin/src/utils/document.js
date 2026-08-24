export const MAX_DOCUMENT_BYTES = 6_000_000;

export function readDocument(file) {
  if (!file) return Promise.resolve(null);
  if (file.size > MAX_DOCUMENT_BYTES) {
    return Promise.reject(
      new Error('That file is too large. Use a document under 6 MB.'),
    );
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve({
        name: file.name,
        type: file.type,
        content: comma >= 0 ? result.slice(comma + 1) : result,
      });
    };
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}
