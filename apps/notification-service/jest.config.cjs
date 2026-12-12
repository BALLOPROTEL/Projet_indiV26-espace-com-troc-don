module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testEnvironment: 'node',
  // Sonar excludes generated Prisma client code; measure application sources only.
  coveragePathIgnorePatterns: ['/node_modules/', '<rootDir>/generated/prisma/'],
  testRegex: '/src/.*\\.spec\\.ts$',
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      {
        tsconfig: 'tsconfig.json',
      },
    ],
  },
};
