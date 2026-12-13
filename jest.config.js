/** Unit tests cover the pure domain logic (no React Native runtime needed). */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/__tests__'],
  // Shared helpers, not test files.
  testPathIgnorePatterns: ['/node_modules/', '/__tests__/support/'],
  // The server imports its own files as './x.js' (Node ESM); load the .ts source.
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
    // One copy of the Anthropic SDK for everything. After `npm ci` in server/, server/core.ts
    // would load server/node_modules/@anthropic-ai/sdk, and a test's jest.mock (which mocks the
    // root copy) wouldn't reach it, so the real client would run.
    '^@anthropic-ai/sdk$': '<rootDir>/node_modules/@anthropic-ai/sdk',
  },
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { tsconfig: { strict: true, esModuleInterop: true, module: 'commonjs', target: 'es2020', types: ['jest', 'node'], isolatedModules: true, rootDir: '.' } }],
  },
};
