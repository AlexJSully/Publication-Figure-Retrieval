import { withPmcPrefix } from "./pmcId";

describe("withPmcPrefix", () => {
	it.each([
		{ id: "123", want: "PMC123" },
		{ id: "PMC123", want: "PMC123" },
	])("returns $want for $id", ({ id, want }) => {
		expect(withPmcPrefix(id)).toBe(want);
	});
});
