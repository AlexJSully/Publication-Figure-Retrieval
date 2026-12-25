import axios from "axios";
import xml2js from "xml2js";
import { PMC_CLOUD_BASE_URL, PMC_CLOUD_REQUEST_TIMEOUT_MS } from "../constants";
import type { ArticleMetadata } from "../types";
import { getErrorMessage } from "../utils/getErrorMessage";
import { assertValidPmcId, withPmcPrefix } from "../utils/pmcId";

/** Error thrown when an article has no version in the PMC Article Datasets. */
export class ArticleNotInDatasetError extends Error {
	/** Creates the error for `pmcId`, naming the article in its message. */
	constructor(pmcId: string) {
		super(`Article ${pmcId} is not in the PMC Article Datasets`);
		this.name = "ArticleNotInDatasetError";
	}
}

/**
 * Fetches the metadata JSON of an article's latest version from the PMC Cloud Service.
 *
 * Versions are found by listing the bucket under the "<pmcid>." prefix, since not every article has a version 1.
 *
 * @param pmcId - The PMC ID, with or without the "PMC" prefix
 * @returns Metadata of the highest-numbered article version
 * @throws Error if the PMC ID is not "PMC" followed by digits, or digits alone
 * @throws ArticleNotInDatasetError if the article has no version in the dataset
 * @throws Error if a request to the bucket fails, or the metadata names a different article version
 *
 * @see https://pmc-oa-opendata.s3.amazonaws.com/README.txt
 * @see https://pmc.ncbi.nlm.nih.gov/tools/pmcaws/
 */
export async function fetchArticleMetadata(pmcId: string): Promise<ArticleMetadata> {
	assertValidPmcId(pmcId);
	const pmcIdWithPrefix = withPmcPrefix(pmcId);

	try {
		const listing = await axios.get(PMC_CLOUD_BASE_URL, {
			params: { "list-type": 2, prefix: `${pmcIdWithPrefix}.`, delimiter: "/" },
			timeout: PMC_CLOUD_REQUEST_TIMEOUT_MS,
		});
		const version = await latestVersion(listing.data, pmcIdWithPrefix);

		if (version === undefined) {
			throw new ArticleNotInDatasetError(pmcIdWithPrefix);
		}

		const metadata = await axios.get<ArticleMetadata>(
			`${PMC_CLOUD_BASE_URL}/metadata/${pmcIdWithPrefix}.${version}.json`,
			{ timeout: PMC_CLOUD_REQUEST_TIMEOUT_MS },
		);

		// Image selection trusts these fields to scope media to this article version
		const { pmcid, version: metadataVersion } = metadata.data;
		if (pmcid !== pmcIdWithPrefix || metadataVersion !== version) {
			throw new Error(`Metadata names ${pmcid}.${metadataVersion}, not ${pmcIdWithPrefix}.${version}`);
		}

		return metadata.data;
	} catch (error) {
		if (error instanceof ArticleNotInDatasetError) {
			throw error;
		}

		throw new Error(`Failed to fetch metadata for ${pmcIdWithPrefix}: ${getErrorMessage(error)}`, { cause: error });
	}
}

/** Returns the highest version number among the "<pmcid>.<version>/" prefixes in an S3 ListObjectsV2 response. */
async function latestVersion(listingXml: string, pmcId: string): Promise<number | undefined> {
	const result = await xml2js.parseStringPromise(listingXml);
	const commonPrefixes: Array<{ Prefix?: string[] }> = result?.ListBucketResult?.CommonPrefixes ?? [];
	const versionStart = `${pmcId}.`.length;

	const versions = commonPrefixes
		.map((commonPrefix) => commonPrefix.Prefix?.[0] ?? "")
		.filter((prefix) => prefix.startsWith(`${pmcId}.`) && prefix.endsWith("/"))
		.map((prefix) => prefix.slice(versionStart, -1))
		.filter((version) => /^\d+$/.test(version))
		.map(Number);

	return versions.length > 0 ? Math.max(...versions) : undefined;
}
