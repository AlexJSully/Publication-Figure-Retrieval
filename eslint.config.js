const babelParser = require("@babel/eslint-parser");
const js = require("@eslint/js");

module.exports = [
	{
		ignores: [
			"**/*.min.js",
			".vscode/**/*",
			"eslint.config.js",
			"node_modules/**/*",
			"build/**/*",
			"coverage/**/*",
		],
	},
	js.configs.recommended,
	{
		languageOptions: {
			ecmaVersion: "latest",
			sourceType: "commonjs",
			parserOptions: {
				ecmaFeatures: {
					modules: true,
				},
			},
		},
		rules: {
			"class-methods-use-this": "off",
			"consistent-return": "off",
			indent: ["error", "tab"],
			"no-console": "off",
			"no-continue": "off",
			"no-html-link-for-pages": "off",
			"no-param-reassign": "off",
			"no-restricted-syntax": "off",
			"no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
			radix: "off",
			semi: ["error", "always"],
		},
	},
	{
		files: ["**/*.ts"],
		languageOptions: {
			parser: babelParser,
			parserOptions: {
				babelOptions: { parserOpts: { plugins: ["typescript"] } },
				requireConfigFile: false,
			},
			sourceType: "module",
		},
		rules: {
			// TypeScript checks both of these and also understands types, which these rules do not
			"no-undef": "off",
			"no-unused-vars": "off",
		},
	},
];
