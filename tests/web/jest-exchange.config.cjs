const path = require('node:path');
const root = path.resolve(__dirname, '../..');

// Use the already locked Jest/ts-jest tooling; no new dependencies.
module.exports = {
  rootDir: root,
  testEnvironment: 'node',
  testMatch: ['<rootDir>/apps/web/tests/exchange-space.coverage.cjs'],
  transform: {
    '^.+\\.tsx?$': [
      require.resolve('ts-jest', { paths: [path.join(root, 'apps/catalog-service')] }),
      { tsconfig: { target: 'ES2022', module: 'CommonJS', moduleResolution: 'Node',
        jsx: 'react-jsx', esModuleInterop: true, isolatedModules: true } },
    ],
  },
  collectCoverageFrom: ['apps/web/components/exchange-space.tsx'],
  coverageDirectory: '<rootDir>/reports/sonar/web-exchange',
  coverageReporters: ['text', ['lcovonly', { projectRoot: root }]],
  coverageThreshold: { global: { lines: 80 } },
};
