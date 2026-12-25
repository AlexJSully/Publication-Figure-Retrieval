import type { ThrottleFunction } from "../types";
import { getErrorMessage } from "../utils/getErrorMessage";
import { createCacheDir, readCache, writeCache } from "./articleCache";
import { downloadFigures } from "./downloadFigures";

/**
 * Fetches article metadata and figures based on PMCIDs in batches of 50.
 *
 * This function skips IDs already present in `build/output/cache/<species>.json` and passes
 * the rest of each batch to `downloadFigures`. Only the IDs `downloadFigures` reports
 * as handled are added to the cache, so failed articles are retried on the next run.
 * The cache is saved after each batch.
 *
 * @returns {Promise<void>} A promise that resolves when all article details have been fetched and processed.
 *
 * @example
 * const throttle = throttledQueue({ maxPerInterval: 3, interval: 1000 });
 * const pmids = ["PMC123456", "PMC654321", ...];
 * const species = "Homo_sapiens";
 * await fetchArticleDetails(throttle, pmids, species);
 */
export async function fetchArticleDetails(
	/** The throttling function to control the rate of API requests. */
	throttle: ThrottleFunction,
	/** An array of PMC IDs to fetch details for. */
	pmids: string[],
	/** The species name to be used in the processing of figures. */
	species: string,
): Promise<void> {
	/** Number of PMC IDs processed between cache writes. */
	const batchSize = 50;

	/** The species name as shown in log messages. */
	const speciesName = species.replaceAll("_", " ");
	/** IDs of the species' articles handled so far, in the order they were handled. */
	const cachedIDs = readCache(species);

	// Ensure cache directory exists before first write.
	createCacheDir();

	// Nothing to fetch for an empty ID list.
	if (!pmids || pmids.length === 0) {
		console.log(`No PMC IDs provided for ${speciesName}.`);
		return;
	}

	for (let i = 0; i < pmids.length; i += batchSize) {
		// Extract a fixed-size batch.
		const batch = pmids.slice(i, i + batchSize);

		// Skip IDs that were previously processed.
		const newBatch = batch.filter((id) => !cachedIDs.has(id));

		if (newBatch.length === 0) {
			console.log(`All IDs in ${speciesName} batch ${i + 1}-${i + batch.length} are already cached.`);

			continue;
		}

		console.log(`Fetching ${speciesName} article details for batch ${i + 1}-${i + batch.length}...`);

		const handledIds = await downloadFigures(throttle, newBatch, species);

		// Persist only handled IDs so reruns resume without skipping articles that failed.
		handledIds.forEach((id) => cachedIDs.add(id));

		try {
			writeCache(species, cachedIDs);
		} catch (error: unknown) {
			console.error("Error saving the article cache:", getErrorMessage(error), { species, batch: i });
		}
	}
}
