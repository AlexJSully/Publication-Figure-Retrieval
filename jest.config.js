module.exports = {
	clearMocks: true,
	coverageDirectory: "coverage",
	// The tests run compiled, away from build/output, which holds the downloaded figures and the resume cache
	roots: ["<rootDir>/build/tests"],
	testEnvironment: "node",
	verbose: true,
};
