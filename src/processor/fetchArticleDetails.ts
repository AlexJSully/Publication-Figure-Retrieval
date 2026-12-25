import fs from "fs";
import path from "path";
import type { ThrottleFunction } from "../types";
import { downloadFigures } from "./downloadFigures";
import { withPmcPrefix } from "./fetchArticleMetadata";

/** Directory holding the downloaded figures and the caches. */
const outputDir = path.resolve(__dirname, "../output");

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

	/** Path to the species' cached IDs file. */
	const cachedIDsFilePath = path.join(outputDir, "cache", `${species}.json`);
	/** IDs of the species' articles handled so far, in the order they were handled. */
	const cachedIDs = readCache(cachedIDsFilePath, species);

	// Ensure cache directory exists before first write.
	fs.mkdirSync(path.dirname(cachedIDsFilePath), { recursive: true });

	// Nothing to fetch for an empty ID list.
	if (!pmids || pmids.length === 0) {
		console.log(`No PMC IDs provided for ${species.replace("_", " ")}.`);
		return;
	}

	for (let i = 0; i < pmids.length; i += batchSize) {
		// Extract a fixed-size batch.
		const batch = pmids.slice(i, i + batchSize);

		// Skip IDs that were previously processed.
		const newBatch = batch.filter((id) => !cachedIDs.has(id));

		if (newBatch.length === 0) {
			console.log(
				`All IDs in ${species.replace("_", " ")} batch ${i + 1}-${i + batch.length} are already cached.`,
			);

			continue;
		}

		console.log(
			`Fetching ${species.replace("_", " ")} article details for batch ${i + 1}-${i + newBatch.length}...`,
		);

		const handledIds = await downloadFigures(throttle, newBatch, species);

		// Persist only handled IDs so reruns resume without skipping articles that failed.
		handledIds.forEach((id) => cachedIDs.add(id));

		try {
			writeCache(cachedIDsFilePath, cachedIDs);
		} catch (error: unknown) {
			const errorMessage = error instanceof Error ? error.message : String(error);
			console.error("Error saving the article cache:", errorMessage, { species, batch: i });
		}
	}
}

/**
 * Returns the IDs of the species' articles handled on earlier runs.
 *
 * A species without its own cache file starts from `id.json`, a cache shared by all species, keeping only the IDs
 * whose figure folder exists for this species.
 */
function readCache(filePath: string, species: string): Set<string> {
	if (fs.existsSync(filePath)) {
		return new Set<string>(JSON.parse(fs.readFileSync(filePath, "utf-8")));
	}

	const sharedFilePath = path.join(path.dirname(filePath), "id.json");
	if (!fs.existsSync(sharedFilePath)) return new Set();

	const sharedIDs: string[] = JSON.parse(fs.readFileSync(sharedFilePath, "utf-8"));

	return new Set(sharedIDs.filter((id) => fs.existsSync(path.join(outputDir, species, withPmcPrefix(id)))));
}

/**
 * Saves the cached IDs as a JSON array.
 *
 * The array is written to a temporary file that then replaces the cache, so a write that stops part-way leaves the
 * previous cache readable.
 */
function writeCache(filePath: string, cachedIDs: Set<string>): void {
	const temporaryFilePath = `${filePath}.tmp`;

	fs.writeFileSync(temporaryFilePath, JSON.stringify([...cachedIDs], null, 2));
	fs.renameSync(temporaryFilePath, filePath);
}
