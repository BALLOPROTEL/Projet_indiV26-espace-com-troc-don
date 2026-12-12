module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testEnvironment: 'node',
  testRegex: '/src/.*\\.spec\\.ts$',
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      {
        tsconfig: 'tsconfig.json',
      },
    ],
  },
  collectCoverageFrom: [
    'src/health/health.controller.ts',
    'src/listings/listings.service.ts',
    'src/listings/listing-reports.service.ts',
    'src/listings/moderation.controller.ts',
    'src/contact/moderation-audit-privacy.ts',
    'src/contact/privacy-execution.service.ts',
    'src/listings/listing-images.service.ts',
    'src/listings/image-file.validator.ts',
    'src/products/product-images.service.ts',
    'src/marketplace/marketplace-rules.service.ts',
  ],
  coverageDirectory: '../../coverage/catalog-service',
  coverageReporters: ['text', 'text-summary', 'json-summary', 'lcov'],
  coverageThreshold: {
    './src/listings/moderation.controller.ts': { lines: 80, statements: 80 },
    './src/contact/moderation-audit-privacy.ts': { lines: 80, statements: 80 },
    './src/listings/listings.service.ts': {
      lines: 80,
      statements: 80,
    },
    './src/listings/listing-images.service.ts': {
      lines: 80,
      statements: 80,
    },
    './src/listings/image-file.validator.ts': {
      lines: 80,
      statements: 80,
    },
  },
};
