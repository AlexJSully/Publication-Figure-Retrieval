import fs from "fs";
import path from "path";
import type { ThrottleFunction } from "../types";
import { downloadFigures } from "./downloadFigures";

/**
 * Fetches article metadata and figures based on PMCIDs in batches of 50.
 *
 * This function skips IDs already present in `build/output/cache/id.json` and passes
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

	/** Path to the cached IDs file. */
	const cachedIDsFilePath = path.resolve(__dirname, "../output/cache/id.json");
	/** IDs of the articles handled so far, in the order they were handled. */
	let cachedIDs = new Set<string>();

	if (fs.existsSync(cachedIDsFilePath)) {
		const data = fs.readFileSync(cachedIDsFilePath, "utf-8");
		cachedIDs = new Set<string>(JSON.parse(data));
	} else {
		// Ensure cache directory exists before first write.
		fs.mkdirSync(path.dirname(cachedIDsFilePath), { recursive: true });
	}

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

		try {
			const handledIds = await downloadFigures(throttle, newBatch, species);

			// Persist only handled IDs so reruns resume without skipping articles that failed.
			handledIds.forEach((id) => cachedIDs.add(id));
			writeCache(cachedIDsFilePath, cachedIDs);
		} catch (error: unknown) {
			const errorMessage = error instanceof Error ? error.message : String(error);
			console.error("Error fetching article details:", errorMessage, { species, batch: i });
		}
	}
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
