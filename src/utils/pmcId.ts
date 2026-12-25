import { PMC_ID_PATTERN } from "../constants";

/**
 * Throws unless `pmcId` is a string of "PMC" followed by digits, or digits alone.
 *
 * PMC IDs come from ESearch replies and are put into request URLs and file paths.
 *
 * @throws Error if the PMC ID does not match {@link PMC_ID_PATTERN}
 */
export function assertValidPmcId(pmcId: unknown): asserts pmcId is string {
	if (typeof pmcId !== "string" || !PMC_ID_PATTERN.test(pmcId)) {
		throw new Error(`Invalid PMC ID: ${JSON.stringify(pmcId)}`);
	}
}

/** Returns the PMC ID with its "PMC" prefix, adding it to a digits-only ID. */
export function withPmcPrefix(pmcId: string): string {
	return pmcId.startsWith("PMC") ? pmcId : `PMC${pmcId}`;
}
