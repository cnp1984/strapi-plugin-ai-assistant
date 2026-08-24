import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const PACKAGES = [
  { id: 'mammoth', use: 'Word (.docx) text' },
  { id: 'jszip', use: 'Word (.docx) images' },
  { id: 'pdf-parse', use: 'PDF text' },
  { id: 'unpdf', use: 'PDF images' },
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
  return {
    ready: items.every((item) => item.installed),
    packages: items,
  };
}

export default {
  PACKAGES,
  parserStatus,
};
