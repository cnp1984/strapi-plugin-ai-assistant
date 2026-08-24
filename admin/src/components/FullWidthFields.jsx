import { Flex } from '@strapi/design-system';
import { styled } from 'styled-components';

export const FullWidthFields = styled(Flex)`
  width: 100%;
  align-self: stretch;

  & > * {
    width: 100%;
    max-width: 100%;
  }

  input,
  textarea,
  button[role='combobox'],
  [role='combobox'] {
    width: 100% !important;
    max-width: 100%;
  }
`;
