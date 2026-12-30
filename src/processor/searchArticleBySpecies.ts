import axios from "axios";
import { RetryError } from "throttled-queue";
import {
	ESEARCH_MAX_IDS,
	ESEARCH_RETRY_DELAY_MS,
	ESEARCH_URL,
	EUTILS_REQUEST_TIMEOUT_MS,
	MAX_PMC_UID,
} from "../constants";
import type { NCBISearchResponse, ThrottleFunction } from "../types";
import { getErrorMessage } from "../utils/getErrorMessage";
import { getNcbiApiKey } from "../utils/ncbiApiKey";

/** One ESearch reply: the IDs it lists, and how many articles match the query in total. */
interface SearchResult {
	/** PMC IDs in the reply, at most {@link ESEARCH_MAX_IDS} of them. */
	ids: string[];
	/** Number of articles matching the query, which can be more than `ids` holds. */
	count: number;
}

/**
 * Fetches the PMCIDs of every article matching a species query.
 *
 * This function constructs a query for the specified species and calls
 * the NCBI E-utilities ESearch API (`db=pmc`, `retmode=json`).
 * PMC has no organism field, so NCBI matches the species name in any part of an article's text.
 * The query includes the `open_access` and `author_manuscript` filters.
 * When `NCBI_API_KEY` is set, it appends the key to the request.
 * When more articles match than one reply can hold, it repeats the search over PMC ID ranges.
 *
 * @returns {Promise<string[]>} A promise that resolves to an array of PMCIDs, or an empty array when no articles match.
 * @throws {RetryError} If a request still fails after the throttle's retries run out.
 * @throws {Error} If NCBI rejects a request as invalid or a range that cannot be split further still omits matches.
 *
 * @example
 * const throttle = throttledQueue({ maxPerInterval: 3, interval: 1000 });
 * const species = "Homo_sapiens";
 * const pmids = await searchArticlesBySpecies(throttle, species);
 */
export async function searchArticlesBySpecies(
	/** The throttling function to control the rate of API requests. */
	throttle: ThrottleFunction,
	/** The species name to be used in the query. */
	species: string,
): Promise<string[]> {
	// Construct the species query with the open_access and author_manuscript filters.
	const query = `${species}[organism] AND (open_access[Filter] OR author_manuscript[Filter])`;

	const { ids, count } = await requestIds(throttle, query);
	if (count <= ids.length) return ids;

	console.log(`Found ${count} articles for ${species}; retrieving their IDs in ranges...`);
	const allIds = await searchIdRange(throttle, query, 1, MAX_PMC_UID);

	if (allIds.length < count) {
		console.error(`Retrieved ${allIds.length} of ${count} article IDs for ${species}.`);
	}

	return allIds;
}

/**
 * Returns the PMC IDs from `low` to `high` that match `query`, halving the range until each half fits in one reply.
 * The higher half comes first, so newer articles stay ahead of older ones.
 */
async function searchIdRange(throttle: ThrottleFunction, query: string, low: number, high: number): Promise<string[]> {
	const { ids, count } = await requestIds(throttle, `${query} AND ${low}:${high}[uid]`);
	if (count <= ids.length) return ids;

	// Halving cannot help when nothing is listed or one ID is left, and would otherwise never end
	if (ids.length === 0 || low === high) {
		throw new Error(`ESearch listed ${ids.length} of ${count} articles for PMC IDs ${low} to ${high}`);
	}

	const middle = Math.floor((low + high) / 2);
	const newerIds = await searchIdRange(throttle, query, middle + 1, high);
	const olderIds = await searchIdRange(throttle, query, low, middle);

	return newerIds.concat(olderIds);
}

/**
 * Sends one ESearch request through the shared throttle, which sends it again after a `RetryError`.
 *
 * @throws RetryError if the request, or the search it asks for, still fails when the throttle's retries run out
 * @throws Error if NCBI rejects the request as invalid
 */
async function requestIds(throttle: ThrottleFunction, term: string): Promise<SearchResult> {
	const url = esearchUrl(term);

	return await throttle(async () => {
		try {
			return await sendSearch(url);
		} catch (error: unknown) {
			const message = getErrorMessage(error);
			console.warn(`ESearch request failed: ${message}`);

			if (isRejectedAsInvalid(error)) throw error;

			throw new RetryError({ retryAfter: ESEARCH_RETRY_DELAY_MS, message });
		}
	});
}

/** Returns the ESearch URL for a query, carrying the API key when `NCBI_API_KEY` is set. */
function esearchUrl(term: string): string {
	const params = new URLSearchParams({ db: "pmc", term, retmode: "json", retmax: String(ESEARCH_MAX_IDS) });
	const apiKey = getNcbiApiKey();

	if (apiKey) {
		params.set("api_key", apiKey);
	}

	return `${ESEARCH_URL}?${params}`;
}

/** Returns whether NCBI rejected the request itself, with an HTTP 4xx status other than 429 (too many requests). */
function isRejectedAsInvalid(error: unknown): boolean {
	const status = axios.isAxiosError(error) ? error.response?.status : undefined;

	return status !== undefined && status >= 400 && status < 500 && status !== 429;
}

/**
 * Requests an ESearch URL and reads the reply.
 *
 * @throws Error if the request fails, or the reply holds an `ERROR` or no ID list
 */
async function sendSearch(url: string): Promise<SearchResult> {
	const response = await axios.get<NCBISearchResponse>(url, { timeout: EUTILS_REQUEST_TIMEOUT_MS });
	const result = response.data.esearchresult;

	// NCBI reports a failed search inside a reply with status 200
	if (!result?.idlist || result.ERROR) {
		throw new Error(result?.ERROR ?? "ESearch returned no ID list");
	}

	return { ids: result.idlist, count: Number(result.count ?? result.idlist.length) };
}
