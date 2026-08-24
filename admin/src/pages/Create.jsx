import { Box, Flex, Typography } from '@strapi/design-system';
import { Layouts, Page } from '@strapi/strapi/admin';

import { CreateForm } from '../components/CreateForm';

export default function CreatePage() {
  return (
    <Page.Main>
      <Layouts.Header
        title="Create with AI"
        subtitle="Describe the piece, paste a URL, or upload a PDF / Word document."
      />
      <Layouts.Content>
        <Flex direction="column" alignItems="stretch" gap={4} width="100%">
          <Typography variant="omega" textColor="neutral700">
            Paste a public URL, upload a PDF or Word file, or write a brief.
            Rewrite adapts the source to the site voice. Proofread keeps the
            wording and only fixes typos. Strict keeps the document as written.
            If an image field is enabled in settings, the first image from the
            document or article is uploaded to the media library. The draft
            stays unpublished so you can review and publish.
          </Typography>
          <Box
            background="neutral0"
            padding={6}
            shadow="filterShadow"
            hasRadius
            width="100%"
          >
            <CreateForm />
          </Box>
        </Flex>
      </Layouts.Content>
    </Page.Main>
  );
}
