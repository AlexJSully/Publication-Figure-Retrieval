/** Returns the key in `NCBI_API_KEY` without surrounding whitespace, or undefined when it holds none. */
export function getNcbiApiKey(): string | undefined {
	return process.env.NCBI_API_KEY?.trim() || undefined;
}
