import type { ThrottleFunction } from "../types";
import { getErrorMessage } from "../utils/getErrorMessage";
import { articleOutputDir } from "../utils/outputPaths";
import { withPmcPrefix } from "../utils/pmcId";
import { downloadArticleImages } from "./downloadArticleImages";
import { ArticleNotInDatasetError } from "./fetchArticleMetadata";

/**
 * Downloads the figure images of each article from the PMC Cloud Service, one article at a time.
 *
 * @returns {Promise<string[]>} A promise that resolves, once every article has been processed, with the given IDs
 * of articles whose image download completed, including those with no selected images, and articles that raise
 * `ArticleNotInDatasetError`. Articles that fail for any other reason are left out so they can be retried.
 *
 * @example
 * const throttle = throttledQueue({ maxPerInterval: 3, interval: 1000 });
 * const handledIds = await downloadFigures(throttle, ["123456", "654321"], "Homo_sapiens");
 *
 * @see https://pmc.ncbi.nlm.nih.gov/tools/pmcaws/
 */
export async function downloadFigures(
	/** The throttling function to control the rate of metadata requests. */
	throttle: ThrottleFunction,
	/** The PMC IDs of the articles, with or without the "PMC" prefix. */
	pmcIds: string[],
	/** The species name, used as the output folder. */
	species: string,
): Promise<string[]> {
	const handledIds: string[] = [];

	for (const id of pmcIds) {
		const pmcId = withPmcPrefix(id);
		console.log(`Processing article PMC ID: ${pmcId}`);

		try {
			await downloadArticleImages(throttle, pmcId, articleOutputDir(species, pmcId));
			console.log(`Successfully processed article images for ${pmcId}`);
			handledIds.push(id);
		} catch (error: unknown) {
			if (error instanceof ArticleNotInDatasetError) {
				console.log(`Article ${pmcId} is not in the PMC Article Datasets and has no images to download.`);
				handledIds.push(id);
				continue;
			}

			console.error(`Failed to download article images for ${pmcId}: ${getErrorMessage(error)}`, {
				pmcId,
				species,
			});
		}
	}

	return handledIds;
}
