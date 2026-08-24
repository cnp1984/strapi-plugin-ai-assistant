import { Box, Typography } from '@strapi/design-system';

import { CreateForm } from './CreateForm';

export default function CreateWidget() {
  return (
    <Box padding={2} width="100%">
      <Typography variant="pi" textColor="neutral600">
        Create a draft from a URL, a document, or a brief, then jump to the editor.
      </Typography>
      <Box paddingTop={3}>
        <CreateForm compact />
      </Box>
    </Box>
  );
}
