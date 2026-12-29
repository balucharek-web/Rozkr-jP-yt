import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'public/js/**/*', 'public/assets/**/*']
  },
  firebaseRulesPlugin.configs['flat/recommended']
];
