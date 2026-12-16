const { jestConfig } = require('@salesforce/sfdx-lwc-jest/config');

module.exports = {
    ...jestConfig,
    moduleNameMapper: {
        ...(jestConfig.moduleNameMapper || {}),
        '^c/portalTokens$': '<rootDir>/force-app/main/default/lwc/portalTokens/portalTokens.css'
    },
    modulePathIgnorePatterns: ['<rootDir>/.localdevserver'],
    collectCoverageFrom: [
        'force-app/main/default/lwc/**/*.js',
        '!force-app/main/default/lwc/**/__tests__/**'
    ]
};
