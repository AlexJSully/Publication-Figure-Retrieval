module.exports = {
	clearMocks: true,
	coverageDirectory: "coverage",
	moduleFileExtensions: ["js", "json", "node", "ts"],
	// The tests run compiled, away from build/output, which holds the downloaded figures and the resume cache
	roots: ["<rootDir>/build/tests"],
	testEnvironment: "node",
	testMatch: ["**/*.test.ts", "**/*.spec.ts", "**/*.test.js", "**/*.spec.js", "**/*.*_test.js", "**/*.*_test.ts"],
	testPathIgnorePatterns: ["/node_modules/"],
	verbose: true,
};
