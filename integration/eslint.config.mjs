import baseConfig from '../eslint.config.mjs';

const eslintConfig = [
  ...baseConfig,
  {
    files: ['**/*.ts'],
    // Override or add rules here
    rules: {},
  },
];

export default eslintConfig;
