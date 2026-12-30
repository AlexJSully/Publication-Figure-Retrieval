import { throttledQueue } from "throttled-queue";
import { ESEARCH_MAX_RETRIES } from "./constants";
import speciesData from "./data/species.json";
import { fetchArticleDetails } from "./processor/fetchArticleDetails";
import { searchArticlesBySpecies } from "./processor/searchArticleBySpecies";
import type { SpeciesData } from "./types";
import { getErrorMessage } from "./utils/getErrorMessage";
import { getNcbiApiKey } from "./utils/ncbiApiKey";

/**
 * The number of API calls allowed per second.
 * If an API key is provided, we can make up to 10 calls per second.
 * Otherwise, we are limited to 3 calls per second.
 * See [Entrez Programming Utilities Help](https://www.ncbi.nlm.nih.gov/books/NBK25497/) for more information.
 */
const callsPerSecond = getNcbiApiKey() ? 10 : 3;

/** Throttled queue for the API */
const throttle = throttledQueue({
	maxPerInterval: callsPerSecond,
	interval: 1000,
	maxRetries: ESEARCH_MAX_RETRIES,
});

/** The list of species to search for. */
const speciesList = Object.keys(speciesData as SpeciesData);

/** Runs the end-to-end retrieval workflow for all configured species. */
export async function main() {
	const failedSpecies: string[] = [];

	for (const species of speciesList) {
		console.log(`Searching articles for the species: ${species}...`);

		let pmids: string[];
		try {
			pmids = await searchArticlesBySpecies(throttle, species);
		} catch (error: unknown) {
			console.error("Error fetching articles:", getErrorMessage(error), { species });
			failedSpecies.push(species);
			continue;
		}

		if (pmids.length > 0) {
			await fetchArticleDetails(throttle, pmids, species);
		} else {
			console.log(`No articles to process for the species: ${species}.`);
		}
	}

	if (failedSpecies.length > 0) {
		console.error(`Search failed for ${failedSpecies.length} species: ${failedSpecies.join(", ")}.`);
		process.exitCode = 1;
	}
}

// Execute only when run directly from Node.
if (require.main === module) {
	main();
}
