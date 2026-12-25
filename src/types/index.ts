/**
 * Throttle function type that wraps async operations with rate limiting.
 * @template T The return type of the throttled function
 */
export type ThrottleFunction = <T>(fn: () => Promise<T>) => Promise<T>;

/** Body of an NCBI E-utilities ESearch reply. */
export interface NCBISearchResponse {
	/** Absent when the reply is not valid JSON. */
	esearchresult?: {
		/** Can be absent when the search failed. */
		idlist?: string[];
		/** Number of articles matching the query. */
		count?: string;
		/** Reason the search failed. */
		ERROR?: string;
	};
}

/** XML attribute structure used in parsed XML documents. */
export interface XMLAttributes {
	[key: string]: string;
}

/** Graphic element in PMC article XML representing a figure image. */
export interface XMLGraphic {
	$: XMLAttributes & {
		"xlink:href": string;
	};
}

/** Figure element in PMC article XML containing graphics and metadata. */
export interface XMLFigure {
	graphic?: XMLGraphic[];
	label?: string[];
	caption?: unknown[];
}

/** Body section of PMC article containing figures. */
export interface XMLBody {
	fig?: XMLFigure[];
	sec?: unknown[];
	p?: unknown[];
}

/** Complete PMC article structure from XML parsing. */
export interface PMCArticle {
	body?: XMLBody[];
	back?: unknown[];
}

/** Metadata JSON for one article version in the PMC Cloud Service. */
export interface ArticleMetadata {
	/** PMC accession ID, e.g. "PMC4287867". */
	pmcid: string;
	/** Article version number; the version's objects sit under the "<pmcid>.<version>/" prefix. */
	version: number;
	/** S3 URLs of the version's images and supplementary files; a URL may carry an `md5` query parameter. */
	media_urls?: string[];
}

/** Species data structure from species.json. */
export interface SpeciesData {
	[speciesKey: string]: {
		alias: string[];
	};
}

/** Error with additional context for logging. */
export interface ContextualError extends Error {
	context?: {
		species?: string;
		pmcId?: string;
		url?: string;
		filepath?: string;
	};
}
