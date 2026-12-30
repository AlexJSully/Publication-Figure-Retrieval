# searchArticleBySpecies Module

## Overview

The `searchArticleBySpecies` module handles the discovery of scientific publications in NCBI's PubMed Central database based on species queries. It serves as the entry point for the figure retrieval pipeline.

## Module Architecture

```mermaid
graph TD
    accTitle: searchArticlesBySpecies Module Architecture
    accDescr: A species name is turned into a query, which is sent to the NCBI esearch API. The JSON response is processed to extract the PMC ID list and the total number of matches. If the reply lists every match, the ID list is returned as an array. If not, the search is repeated over PMC ID ranges, halving a range until its matches fit in one reply, and the joined ID list is returned. If a request fails or times out, or a reply holds an error or no ID list, the request is sent again up to three times; if it still fails, the error is thrown to the caller.

    A[Species Name Input] --> B[Query Construction]
    B --> C[NCBI E-search API Call]
    C --> D[JSON Response Processing]
    D --> E[PMC ID Extraction]
    E --> J{Every Match Listed?}
    J -->|Yes| F[Return ID Array]
    J -->|No| K[Search Each Half of the PMC ID Range]
    K --> C

    subgraph "Error Handling"
        G[Request or Reply Error] --> L{Retries Left?}
        L -->|No| H[Throw Error]
    end

    C --> G
    L -->|Yes| C
```

## Function: `searchArticlesBySpecies`

### Signature

```typescript
export async function searchArticlesBySpecies(throttle: ThrottleFunction, species: string): Promise<string[]>;
```

### Parameters

| Parameter  | Type               | Required | Description                                                      |
| ---------- | ------------------ | -------- | ---------------------------------------------------------------- |
| `throttle` | `ThrottleFunction` | Yes      | Throttling function from `throttled-queue` for API rate limiting |
| `species`  | `string`           | Yes      | Species name, with underscores or spaces (e.g., "Homo_sapiens")  |

### Return Value

- **Type**: `Promise<string[]>`
- **Description**: The PMC IDs of every article matching the query, exactly as NCBI lists them in `esearchresult.idlist` (see [`src/processor/searchArticleBySpecies.ts`](../../../src/processor/searchArticleBySpecies.ts)), or an empty array when no articles match.
- **Throws**: Rejects with a `RetryError` when a request still fails after its retries, or an `Error` when NCBI rejects the request as invalid or a range that cannot be split further still omits matches.
- **Example**: `["123456", "789012"]` (exact contents depend on the API response)

### API Integration

#### NCBI E-search Endpoint

```typescript
// Query construction with the open_access and author_manuscript filters.
const query = `${species}[organism] AND (open_access[Filter] OR author_manuscript[Filter])`;
const baseUrl = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi";
const params = new URLSearchParams({
	db: "pmc", // PubMed Central database
	term: query,
	retmode: "json", // JSON response format
	retmax: "9999", // The most IDs NCBI lists in one reply
});
const url = `${baseUrl}?${params}`;
```

#### Fields Searched

PMC has no organism field. NCBI turns `[organism]` into a search of the MeSH terms and of all text, so an article that only mentions the species also matches. The `querytranslation` value in the reply shows the search NCBI ran.

#### Query Examples

```typescript
// Human articles
const humanQuery = "Homo_sapiens[organism] AND (open_access[Filter] OR author_manuscript[Filter])";
// URL: ...esearch.fcgi?db=pmc&term=Homo_sapiens%5Borganism%5D+AND+%28open_access%5BFilter%5D+OR+author_manuscript%5BFilter%5D%29&retmode=json&retmax=9999

// Plant model organism
const plantQuery = "Arabidopsis_thaliana[organism] AND (open_access[Filter] OR author_manuscript[Filter])";
// URL: ...esearch.fcgi?db=pmc&term=Arabidopsis_thaliana%5Borganism%5D+AND+%28open_access%5BFilter%5D+OR+author_manuscript%5BFilter%5D%29&retmode=json&retmax=9999
```

### Usage Examples

#### Basic Usage

```typescript
import { throttledQueue } from "throttled-queue";
import { searchArticlesBySpecies } from "./searchArticleBySpecies";

// Configure rate limiting
const throttle = throttledQueue({
	maxPerInterval: 3, // 3 requests per second (no API key)
	interval: 1000,
});

// Search for human articles
const humanPmcIds = await searchArticlesBySpecies(throttle, "Homo_sapiens");
console.log(`Found ${humanPmcIds.length} human articles`);
// Output: Found 15724 human articles
```

#### Multiple Species Processing

```typescript
const speciesList = ["Homo_sapiens", "Mus_musculus", "Arabidopsis_thaliana", "Caenorhabditis_elegans"];

const results = new Map<string, string[]>();

for (const species of speciesList) {
	console.log(`Searching for ${species}...`);
	const pmcIds = await searchArticlesBySpecies(throttle, species);
	results.set(species, pmcIds);

	console.log(`${species}: ${pmcIds.length} articles found`);
}

// Example output:
// Searching for Homo_sapiens...
// Homo_sapiens: 15724 articles found
// Searching for Mus_musculus...
// Mus_musculus: 12453 articles found
```

#### With API Key (Faster Rate Limiting)

```typescript
// Configure for API key usage (10 req/sec vs 3 req/sec)
const throttleWithKey = throttledQueue({
	maxPerInterval: 10,
	interval: 1000,
});

// Set environment variable
process.env.NCBI_API_KEY = "your_api_key_here";

const pmcIds = await searchArticlesBySpecies(throttleWithKey, "Cannabis_sativa");
```

### Response Processing

#### NCBI JSON Response Structure

```json
{
	"header": {
		"type": "esearch",
		"version": "0.3"
	},
	"esearchresult": {
		"count": "1247",
		"retmax": "1247",
		"retstart": "0",
		"idlist": ["123456", "789012", "345678"],
		"translationset": [],
		"translationstack": [],
		"querytranslation": "(\"zea mays\"[MeSH Terms] OR (\"zea\"[All Fields] AND \"mays\"[All Fields]) OR \"zea mays\"[All Fields]) AND (\"open access\"[Filter] OR \"author manuscript\"[Filter])"
	}
}
```

#### Processing Logic

```typescript
// Simplified from the implementation
const { ids, count } = await requestIds(throttle, query);
if (count <= ids.length) return ids; // The reply lists every match

return await searchIdRange(throttle, query, 1, MAX_PMC_UID); // Search PMC ID ranges instead
```

#### Searches Above 9,999 Matches

ESearch lists at most 9,999 IDs for a query. When `count` is higher than the number of IDs listed, the function adds a PMC ID range to the query and halves the range until each half fits in one reply:

```text
<query> AND 1:999999999[uid]           more matches than one reply lists
<query> AND 500000001:999999999[uid]   fits, IDs kept
<query> AND 1:500000000[uid]           more matches than one reply lists, halved again
```

- The higher half is searched first, so newer articles stay ahead of older ones.
- Every range request goes through the throttle.
- If a range request still fails after its retries, the whole search rejects with that error rather than returning a partial list.
- If the ranges list fewer IDs than the first reply counted, the shortfall is logged and the IDs found are returned.

### Error Handling

A request that fails, or whose reply holds an `ERROR` or no ID list, is logged as `ESearch request failed: <message>` and sent again up to 3 times (`ESEARCH_MAX_RETRIES`), 5 seconds apart (`ESEARCH_RETRY_DELAY_MS`). A request rejected with an HTTP 4xx status other than 429 is not sent again. The retries run in the throttle, which needs `maxRetries` set as in [`src/index.ts`](../../../src/index.ts); without it, `throttled-queue` allows 30.

The function lets the errors that remain reject the returned promise so callers can distinguish a failed search from an empty result. `main` catches the error, logs it with the prefix `Error fetching articles:`, records the species, continues with the remaining species, prints the failed species list at the end, and sets `process.exitCode = 1`:

| Cause                                                         | Error message                                           |
| ------------------------------------------------------------- | ------------------------------------------------------- |
| Request fails, for example with HTTP 429 or a network error   | The request error's message                             |
| No reply within 30 seconds (`EUTILS_REQUEST_TIMEOUT_MS`)      | The request error's message                             |
| Reply with status 200 that holds an `ERROR`                   | The `ERROR` text from NCBI                              |
| Reply with no ID list and no `ERROR`                          | `ESearch returned no ID list`                           |
| A range that cannot be split further still omits some matches | `ESearch listed <n> of <count> articles for PMC IDs...` |

#### Invalid Species Names

```typescript
// Non-existent species
const pmcIds = await searchArticlesBySpecies(throttle, "Nonexistent_species");
console.log(pmcIds); // [] (empty array, not an error)
```

### Integration Patterns

#### Pipeline Integration

```mermaid
sequenceDiagram
    accTitle: searchArticlesBySpecies Pipeline Integration
    accDescr: The main process calls searchArticlesBySpecies with a species name. The function sends an HTTP GET request to NCBI esearch and receives a JSON response with PMC IDs, sending further requests over PMC ID ranges when more articles match than one reply lists. It returns the PMC IDs to the main process, or rejects if the search fails. If the search fails, the main process logs the error, records the species as failed, and continues with the next species. If PMC IDs are found, the main process passes them to fetchArticleDetails; otherwise it logs that there are no articles to process.

    participant M as Main Process
    participant S as searchArticlesBySpecies
    participant API as NCBI E-search
    participant F as fetchArticleDetails

    M->>S: Call with species name
    S->>API: HTTP GET request
    API-->>S: JSON response with PMC IDs
    opt More matches than the reply lists
        S->>API: HTTP GET request per PMC ID range
        API-->>S: JSON response with PMC IDs
    end
    S-->>M: Return PMC ID array

    alt PMC IDs found
        M->>F: Pass PMC IDs for processing
    else No PMC IDs
        M->>M: Log "No articles to process"
    end
```

#### Custom Filtering

```typescript
async function searchWithFilters(species: string, minYear: number) {
	const allPmcIds = await searchArticlesBySpecies(throttle, species);

	// Note: Advanced filtering would require additional API calls
	// This is a conceptual example
	console.log(`Found ${allPmcIds.length} articles for ${species}`);

	return allPmcIds;
}
```

### Performance Considerations

#### Rate Limiting

```typescript
// Without API key: 3 requests/second maximum
const throttleNoKey = throttledQueue({ maxPerInterval: 3, interval: 1000 });

// With API key: 10 requests/second maximum
const throttleWithKey = throttledQueue({ maxPerInterval: 10, interval: 1000 });

// A species with up to 9,999 matches takes one request; more matches take one request per PMC ID range
```

#### Large Result Sets

A search for `Arabidopsis_thaliana` returned 195,824 IDs in 100 seconds without an API key in December 2026.

### Testing Examples

#### Unit Test Structure

```typescript
import axios from "axios";
import { searchArticlesBySpecies } from "./searchArticleBySpecies";

jest.mock("axios");

describe("searchArticlesBySpecies", () => {
	const throttle = jest.fn((fn) => fn());

	it("should return PMC IDs for valid species", async () => {
		const mockResponse = {
			data: {
				esearchresult: {
					idlist: ["123456", "789012"],
				},
			},
		};

		(axios.get as jest.Mock).mockResolvedValue(mockResponse);

		const result = await searchArticlesBySpecies(throttle, "Homo_sapiens");

		expect(result).toEqual(["123456", "789012"]);
		expect(axios.get).toHaveBeenCalledWith(
			expect.stringContaining("Homo_sapiens%5Borganism%5D"),
			expect.objectContaining({ timeout: 30000 }),
		);
	});
});
```

### Troubleshooting

#### Common Issues

1. **Empty Results for Valid Species**

    ```typescript
    // Check the console: this line means the search failed, not that nothing matched
    // Error fetching articles: <message> { species: 'Homo_sapiens' }
    // The run also prints "Search failed for <n> species: ..." and exits with code 1
    ```

2. **Rate Limiting Errors**

    ```typescript
    // Ensure throttle function is properly configured
    const throttle = throttledQueue({ maxPerInterval: 3, interval: 1000 });
    ```

3. **Network Connectivity**

    ```typescript
    // Test basic connectivity to NCBI
    try {
    	const response = await axios.get("https://eutils.ncbi.nlm.nih.gov/");
    	console.log("NCBI accessible");
    } catch (error) {
    	console.error("NCBI not accessible:", error);
    }
    ```

This module forms the foundation of the figure retrieval pipeline by providing the initial discovery mechanism for relevant scientific publications.
