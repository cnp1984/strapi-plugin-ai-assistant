import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const PACKAGES = [
  { id: 'mammoth', use: 'Word (.docx) text', required: true },
  { id: 'jszip', use: 'Word (.docx) images', required: true },
  { id: 'pdf-parse', use: 'PDF text', required: true },
  { id: 'unpdf', use: 'PDF images', required: true },
  { id: 'sharp', use: 'PDF image encoding (JPEG)', required: false },
];

function canResolve(name) {
  try {
    require.resolve(name);
    return true;
  } catch {
    return false;
  }
}

function parserStatus() {
  const items = PACKAGES.map((item) => ({
    ...item,
    installed: canResolve(item.id),
  }));
  const required = items.filter((item) => item.required);
  return {
    ready: required.every((item) => item.installed),
    images: canResolve('unpdf') && canResolve('sharp'),
    packages: items,
  };
}

export default {
  PACKAGES,
  parserStatus,
};
