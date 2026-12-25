import { getErrorMessage } from "./getErrorMessage";

describe("getErrorMessage", () => {
	it("returns the message of an Error, without its name", () => {
		expect(getErrorMessage(new TypeError("socket hang up"))).toBe("socket hang up");
	});

	it("returns a thrown value that is not an Error as text", () => {
		expect(getErrorMessage("ENOSPC")).toBe("ENOSPC");
	});
});
