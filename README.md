# strapi-plugin-ai-assistant

Draft, rewrite, translate, and SEO-assist Strapi 5 content from the admin, using OpenAI, Claude, or Gemini.

The plugin reads your content-type schema and fills titles, teasers, rich text (Markdown, HTML, Blocks, or TipTap), SEO fields, dates, and image alt text. Editors can also create a draft from a public URL, a Word/PDF upload, or a short brief.

## Requirements

- Strapi **5.13+** (homepage widget and Content Manager side panel)
- Node **20+**
- An API key for at least one provider: OpenAI, Anthropic (Claude), or Google Gemini

## Install

```bash
npm install strapi-plugin-ai-assistant
```

Rebuild the admin panel and restart Strapi:

```bash
npm run build
npm run develop
```

Strapi loads installed plugins automatically. If you need to toggle it explicitly, add this to `config/plugins.ts`:

```ts
export default {
  'ai-assistant': {
    enabled: true,
  },
};
```

## Configure

Open **Settings → AI Assistant**.

1. Paste an API key for OpenAI, Claude, and/or Gemini. Keys are stored encrypted with `ENCRYPTION_KEY` or, if that is unset, the first value in `APP_KEYS`. If you rotate that secret, saved keys become unreadable and must be pasted again.
2. Pick the default provider and model. Editors can override the model per request.
3. Write a **voice** prompt for your brand. The default is a short generic editorial prompt — replace it with yours.
4. Enable the content types the assistant may edit, and exclude fields it should leave alone.

Optional environment fallbacks (the Settings UI is enough for most sites):

```bash
AI_ASSISTANT_PROVIDER=openai
OPENAI_API_KEY=
OPENAI_MODEL=gpt-5.6-luna
ANTHROPIC_API_KEY=
ANTHROPIC_MODEL=claude-sonnet-5
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.7-flash
ENCRYPTION_KEY=  # recommended; otherwise APP_KEYS is used
```

## Permissions

After install, grant these in **Settings → Administration panel → Roles**:

| Action | Who needs it |
| --- | --- |
| **Use AI Assistant** | Editors who generate, translate, or create drafts |
| **Configure AI Assistant** | Admins who manage keys, voice, and content types |

Super Admin already has both.

## What it can do

From the Content Manager side panel, **Create with AI** in the menu, or the homepage widget:

- Generate or rewrite copy for the current entry, in a locale you pick
- Write SEO title / description / keywords
- Draft from a public URL or a `.docx` / `.pdf` / `.txt` / `.md` file
- Improve, shorten, or retitle
- Generate image alt text
- Translate into other locales (Internationalization)
- Create a new draft entry mapped onto your schema

It skips relations, dynamic zones (except a required zone it can seed), passwords, and most custom fields it does not understand. TipTap JSON, Strapi Blocks, and HTML rich text are all supported.

## Document uploads

Word and PDF parsing ship with the plugin. Uploads go to the server as multipart files (not JSON), up to **6 MB**. Extracted text is capped at about 12 000 characters.

| Package | Used for | Installed with the plugin |
| --- | --- | --- |
| `mammoth` | Word (`.docx`) text | Yes |
| `jszip` | Images embedded in `.docx` | Yes |
| `pdf-parse` | PDF text | Yes |
| `unpdf` | Images inside PDFs | Yes |
| `sharp` | Encoding those PDF images as JPEG | Optional — see below |

Notes:

- `.doc` (Word 97–2003) is not supported. Save as `.docx` or PDF.
- Scanned PDFs with no text layer cannot be read. Copy the text into Brief, or export a text PDF.
- Google Docs: share with **Anyone with the link**, or **File → Download → .docx / .pdf** and upload the file.
- If an image field is enabled for the content type, Create with AI / From source uploads the first usable image from the URL or document into the Media Library.

### `sharp` (PDF cover images)

Strapi already depends on `sharp` for the Media Library, so PDF image encoding usually works with no extra install. This plugin lists `sharp` as an optional dependency for package managers that do not hoist Strapi’s copy (for example pnpm).

If Settings → AI Assistant reports that `sharp` is missing, install it on the **Strapi app** (not only this plugin):

```bash
npm install sharp
```

Without `sharp`, Word/PDF **text** still works. Cover images from PDFs may be skipped; images from `.docx` (`word/media`) still work.

## Internationalization

Translate requires the Strapi **Internationalization** plugin (bundled with Strapi 5) with at least two locales. Enable i18n on the content type. Translations are saved as drafts; media and dates are copied, not rewritten.

Generation uses a **Generate in** locale picker (the default locale is selected first). The model is instructed to write in that language, including Create with AI drafts.

## TipTap and other rich text

- **Markdown** (`richtext`) and **Blocks** work with no extra plugin.
- **TipTap** (JSON `doc`) is supported when the field’s `customField` looks like TipTap / a rich-text custom field. Install that custom-field plugin in your Strapi app if you use it. Applying a preview syncs TipTap editors and the other edit-view fields (including components in the right sidebar) from the form state.

## Local development

This package is built with the [Strapi Plugin SDK](https://docs.strapi.io/cms/plugins-development/create-a-plugin).

```bash
npm install
npm run watch:link
```

In a Strapi 5.13+ app:

```bash
npx yalc add --link strapi-plugin-ai-assistant
npm install
npm run develop
```

```bash
npm run build
npm run verify
```

## Publish

1. Upload `logo.png` (512×512) on the Marketplace form.
2. `npm login` and `npm publish --access public`.
3. Submit the npm URL on the [Strapi Marketplace](https://market.strapi.io/) ([guidelines](https://community.strapi.io/help/market-guidelines)).

## Issues

Open an issue at [github.com/cnp1984/strapi-plugin-ai-assistant/issues](https://github.com/cnp1984/strapi-plugin-ai-assistant/issues). Include your Strapi version, the content-type UID, and whether the request used a URL, a document, or a brief.

## License

MIT
