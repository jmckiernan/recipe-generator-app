/** Unit tests cover the pure domain logic (no React Native runtime needed). */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/__tests__'],
  // Shared helpers, not test files.
  testPathIgnorePatterns: ['/node_modules/', '/__tests__/support/'],
  // The server imports its own files as './x.js' (Node ESM); load the .ts source.
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { tsconfig: { strict: true, esModuleInterop: true, module: 'commonjs', target: 'es2020', types: ['jest', 'node'], isolatedModules: true, rootDir: '.' } }],
  },
};
