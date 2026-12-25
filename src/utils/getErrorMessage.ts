/** Returns the message of a caught value, which JavaScript does not require to be an `Error`. */
export function getErrorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
