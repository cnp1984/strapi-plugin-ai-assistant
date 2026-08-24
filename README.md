# strapi-plugin-ai-assistant

Draft, rewrite, translate, and SEO-assist Strapi 5 content from the admin, using OpenAI, Claude, or Gemini.

The plugin reads your content-type schema and fills titles, teasers, rich text (Markdown, HTML, Blocks, or TipTap), SEO fields, dates, and image alt text. Editors can also create a draft from a public URL, a Word/PDF upload, or a short brief.

## Requirements

- Strapi **5**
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

1. Paste an API key for OpenAI, Claude, and/or Gemini (stored encrypted with `ENCRYPTION_KEY` or `APP_KEYS`).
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

- Generate or rewrite copy for the current entry
- Write SEO title / description / keywords
- Draft from a public URL or a `.docx` / `.pdf` / `.txt` file
- Improve, shorten, or retitle
- Generate image alt text
- Translate into other locales (i18n)
- Create a new draft entry mapped onto your schema

It skips relations, dynamic zones (except a required zone it can seed), passwords, and most custom fields it does not understand. TipTap JSON, Strapi Blocks, and HTML rich text are all supported.

## Local development

This package is built with the [Strapi Plugin SDK](https://docs.strapi.io/cms/plugins-development/create-a-plugin).

```bash
npm install
npm run watch:link
```

In a Strapi 5 app:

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

1. Push this repo to GitHub and add the `repository` / `bugs` fields in `package.json`.
2. Add a 160×160 (or 250–600 px) PNG/JPG logo.
3. `npm login` and `npm publish --access public`.
4. Submit the npm URL on the [Strapi Marketplace](https://market.strapi.io/) ([guidelines](https://community.strapi.io/help/market-guidelines)).

## Issues

Open an issue on this repository. Include your Strapi version, the content-type UID, and whether the request used a URL, a document, or a brief.

## License

MIT
