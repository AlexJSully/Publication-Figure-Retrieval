import { getNcbiApiKey } from "./ncbiApiKey";

describe("getNcbiApiKey", () => {
	afterEach(() => {
		jest.restoreAllMocks();
	});

	it.each([
		{ name: "the key without surrounding whitespace", value: " test-key\r\n", want: "test-key" },
		{ name: "undefined when the variable holds only whitespace", value: "\r\n", want: undefined },
		{ name: "undefined when the variable is not set", value: undefined, want: undefined },
	])("returns $name", ({ value, want }) => {
		jest.replaceProperty(process, "env", { ...process.env, NCBI_API_KEY: value });

		expect(getNcbiApiKey()).toBe(want);
	});
});
