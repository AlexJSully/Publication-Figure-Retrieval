# API Documentation

## Overview

The tool's processing pipeline is composed of five exported functions in the TypeScript source tree:

- [`main`](../../../src/index.ts) in [`src/index.ts`](../../../src/index.ts)
- [`searchArticlesBySpecies`](../../../src/processor/searchArticleBySpecies.ts) in [`src/processor/searchArticleBySpecies.ts`](../../../src/processor/searchArticleBySpecies.ts)
- [`fetchArticleDetails`](../../../src/processor/fetchArticleDetails.ts) in [`src/processor/fetchArticleDetails.ts`](../../../src/processor/fetchArticleDetails.ts)
- [`downloadFigures`](../../../src/processor/downloadFigures.ts) in [`src/processor/downloadFigures.ts`](../../../src/processor/downloadFigures.ts)
- [`downloadArticleImages`](../../../src/processor/downloadArticleImages.ts) in [`src/processor/downloadArticleImages.ts`](../../../src/processor/downloadArticleImages.ts)

These functions call helpers from the modules below:

- [`src/processor/fetchArticleMetadata.ts`](../../../src/processor/fetchArticleMetadata.ts): `fetchArticleMetadata` and `ArticleNotInDatasetError`
- [`src/processor/selectImages.ts`](../../../src/processor/selectImages.ts): `selectImages`
- [`src/processor/articleCache.ts`](../../../src/processor/articleCache.ts): `readCache`, `writeCache` and `createCacheDir`
- [`src/utils/pmcId.ts`](../../../src/utils/pmcId.ts): `withPmcPrefix` and `assertValidPmcId`
- [`src/utils/outputPaths.ts`](../../../src/utils/outputPaths.ts): `OUTPUT_DIR` and `articleOutputDir`
- [`src/utils/getErrorMessage.ts`](../../../src/utils/getErrorMessage.ts): `getErrorMessage`
- [`src/utils/ncbiApiKey.ts`](../../../src/utils/ncbiApiKey.ts): `getNcbiApiKey`

## Execution Order

1. `main` loads species from [`src/data/species.json`](../../../src/data/species.json)
2. `main` calls `searchArticlesBySpecies` for each species
3. `main` calls `fetchArticleDetails` when PMC IDs are returned
4. `fetchArticleDetails` splits the PMC IDs into batches of 50, skips the cached ones, and calls `downloadFigures` with the rest
5. `downloadFigures` calls `downloadArticleImages` for one article at a time
6. `downloadArticleImages` fetches the article's metadata from the PMC Cloud Service with `fetchArticleMetadata`, downloads each selected image, verifies its MD5 digest, and writes verified images to `build/output/[species]/[pmcid]/`
7. `downloadFigures` returns the IDs it handled, and `fetchArticleDetails` adds them to `build/output/cache/[species].json`

## Pipeline Diagram

```mermaid
flowchart TD
    accTitle: API Processing Pipeline
    accDescr: main loads species keys and calls searchArticlesBySpecies for each species. If the search fails it logs the error, records the species as failed, and moves to the next species. If no PMC IDs are returned it logs that and moves to the next species. Otherwise fetchArticleDetails reads the species' cache file, splits the IDs into batches of 50 and skips IDs already cached; a batch with no new IDs is skipped. For a batch with new IDs it calls downloadFigures, which handles one article at a time. For each article it calls downloadArticleImages, which fetches the article metadata through the throttle by listing the PMC Cloud Service bucket for the highest article version and reading its metadata JSON. It selects one image per figure by extension priority, downloads each image, verifies its MD5 digest and writes verified images to build/output/species/pmcid. Articles whose image download completes, including articles with no selected images, and articles not in the PMC Article Datasets are reported as handled; other failures are logged and left out. fetchArticleDetails then adds only the handled IDs to the cache file and continues with the next batch. After all species finish, main lists any failed species and sets process.exitCode to 1.

    A[main in src/index.ts] --> B[Load species keys from src/data/species.json]
    B --> C[searchArticlesBySpecies for each species]
    C --> D{PMC IDs returned?}
    D -->|No| E[Log no articles for species]
    D -->|Yes| F[fetchArticleDetails]
    F --> G[Read cache build/output/cache/species.json]
    G --> H[Batch IDs in groups of 50]
    H --> I[Skip IDs already in cache]
    I --> J{New IDs in batch?}
    J -->|No| K[Continue to next batch]
    J -->|Yes| M[downloadFigures for each article in turn]
    M --> O[downloadArticleImages]
    O --> P[fetchArticleMetadata from PMC Cloud Service through throttle]
    P --> Q[Select one image per figure by extension priority]
    Q --> R[Download each image and verify MD5 digest]
    R --> S[Write verified images to build/output/species/pmcid]
    S --> T[downloadFigures returns handled IDs]
    T --> U[Add handled IDs to cache file]
    U --> K
    E --> V[Next species]
    K --> V
```

## Function Reference

### `main(): Promise<void>`

- Location: [`src/index.ts`](../../../src/index.ts)
- Behaviour:
    - Configures API request throughput via `throttled-queue`
    - Iterates all species keys in [`src/data/species.json`](../../../src/data/species.json)
    - Dispatches species-level processing through `searchArticlesBySpecies` and `fetchArticleDetails`
    - Catches a failed species search, logs `Error fetching articles:`, continues with the remaining species, prints the failed species summary at the end, and sets `process.exitCode = 1`

### `searchArticlesBySpecies(throttle, species): Promise<string[]>`

- Location: [`src/processor/searchArticleBySpecies.ts`](../../../src/processor/searchArticleBySpecies.ts)
- Behaviour:
    - Builds an NCBI ESearch query with `term=<species>[organism] AND (open_access[Filter] OR author_manuscript[Filter])`, using the `open_access` and `author_manuscript` filters. PMC has no organism field, so NCBI matches the species name in any part of an article's text
    - Calls `esearch.fcgi` with `db=pmc`, `retmode=json`, and `retmax=9999` (`ESEARCH_MAX_IDS`), the most IDs NCBI lists in one reply
    - Adds `api_key`, without surrounding whitespace, when `NCBI_API_KEY` holds a key
    - Returns the reply's `esearchresult.idlist` when it lists every matching article
    - Otherwise repeats the query with `AND <low>:<high>[uid]`, halving the PMC ID range until each half fits in one reply, and returns all IDs with the highest range first
    - Logs `Retrieved <n> of <count> article IDs for <species>.` when the ranges list fewer IDs than the first reply counted
    - Sends a request again, up to 3 times (`ESEARCH_MAX_RETRIES`) and 5 seconds apart (`ESEARCH_RETRY_DELAY_MS`), when it fails or its reply holds an `ERROR` or no ID list. A request rejected with an HTTP 4xx status other than 429 is not sent again
    - Rejects with the error when a request still fails after its retries, NCBI rejects the request as invalid, or a range that cannot be split further still omits matches
    - Uses a 30 second request timeout (`EUTILS_REQUEST_TIMEOUT_MS`)

### `fetchArticleDetails(throttle, pmids, species): Promise<void>`

- Location: [`src/processor/fetchArticleDetails.ts`](../../../src/processor/fetchArticleDetails.ts)
- Behaviour:
    - Reads/writes the species' cached IDs in `build/output/cache/<species>.json` through [`src/processor/articleCache.ts`](../../../src/processor/articleCache.ts)
    - Starts a species without a cache file from the shared `build/output/cache/id.json` when that file exists, keeping only the IDs whose folder exists under `build/output/<species>/`
    - Splits IDs into 50-item batches
    - Skips IDs already present in cache
    - Calls `downloadFigures` with the uncached IDs of each batch and waits for it to finish
    - Adds to the cache only the IDs `downloadFigures` returns, so failed articles are retried on the next run
    - Saves the cache after each batch by writing `<species>.json.tmp` and renaming it to `<species>.json`, so an interrupted write leaves the previous cache readable
    - Logs `Error saving the article cache:` when a save fails, and continues with the next batch

### `downloadFigures(throttle, pmcIds, species): Promise<string[]>`

- Location: [`src/processor/downloadFigures.ts`](../../../src/processor/downloadFigures.ts)
- Behaviour:
    - Calls `downloadArticleImages` for each PMC ID, one article at a time, with the output directory `build/output/<species>/<pmcid>`, where `<pmcid>` is the `PMC`-prefixed form from `withPmcPrefix`, as built by `articleOutputDir`
    - Returns the given IDs of articles whose image download completed, including those with no selected images, and of articles that throw `ArticleNotInDatasetError`
    - Logs any other failure and leaves that article out of the returned list, then continues with the next article

### `downloadArticleImages(throttle, pmcId, outputDir): Promise<string[]>`

- Location: [`src/processor/downloadArticleImages.ts`](../../../src/processor/downloadArticleImages.ts)
- Behaviour:
    - Throws `Invalid PMC ID` through `assertValidPmcId` unless the ID is `PMC` followed by digits, or digits alone
    - Fetches the article metadata with `fetchArticleMetadata` inside the throttle
    - Selects images with `selectImages`: media URLs in the `pmc-oa-opendata` bucket under the article version's own `<pmcid>.<version>/` prefix, keeping one file per figure basename by the extension priority in [`src/constants.ts`](../../../src/constants.ts)
    - Skips any media file name containing a `/` or `\` separator or a drive prefix such as `C:`
    - Logs `No images found for <id>.` and returns `[]` when no image is selected
    - Downloads each selected image one at a time from `https://pmc-oa-opendata.s3.amazonaws.com`, outside the throttle
    - Verifies each image against the MD5 digest in the media URL's `md5` query parameter and writes only verified images
    - Creates `outputDir` only when the first verified image is written
    - Throws `<n> of <m> images failed for <id>` if any image fails to download or verify; images already verified stay on disk
    - Returns the file names of the images written

### `fetchArticleMetadata(pmcId): Promise<ArticleMetadata>`

- Location: [`src/processor/fetchArticleMetadata.ts`](../../../src/processor/fetchArticleMetadata.ts)
- Behaviour:
    - Throws `Invalid PMC ID` through `assertValidPmcId` before any request
    - Normalizes the ID to `PMC...` with `withPmcPrefix`
    - Lists the PMC Cloud Service bucket under the `<pmcid>.` prefix with an S3 `ListObjectsV2` request
    - Picks the highest-numbered article version from the `<pmcid>.<version>/` prefixes
    - Fetches `metadata/<pmcid>.<version>.json` from the bucket
    - Throws `ArticleNotInDatasetError` when the article has no version in the PMC Article Datasets
    - Throws `Failed to fetch metadata for <pmcid>: <message>` when a request to the bucket fails, or when the metadata's `pmcid` and `version` are not the ones requested
    - Uses a 30 second request timeout (`PMC_CLOUD_REQUEST_TIMEOUT_MS`)

### `withPmcPrefix(pmcId): string`

- Location: [`src/utils/pmcId.ts`](../../../src/utils/pmcId.ts)
- Behaviour:
    - Returns the ID unchanged when it starts with `PMC`, otherwise prefixes it with `PMC`

### `assertValidPmcId(pmcId): asserts pmcId is string`

- Location: [`src/utils/pmcId.ts`](../../../src/utils/pmcId.ts)
- Behaviour:
    - Throws `Invalid PMC ID: <id>` unless the ID is a string of `PMC` followed by digits, or digits alone (`PMC_ID_PATTERN` in [`src/constants.ts`](../../../src/constants.ts))

### `ArticleNotInDatasetError`

- Location: [`src/processor/fetchArticleMetadata.ts`](../../../src/processor/fetchArticleMetadata.ts)
- Behaviour:
    - Error class thrown when an article has no version in the PMC Article Datasets, with the message `Article <pmcid> is not in the PMC Article Datasets`

## Notes

- Cache file format is a JSON array of ID strings, stored exactly as they were passed to `fetchArticleDetails` (the ESearch `idlist` values), not an object.
