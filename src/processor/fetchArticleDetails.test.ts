import axios from "axios";
import fs from "fs";
import path from "path";
import { type FakeArticle, fakePmcCloud } from "../__fixtures__/pmcCloud";
import { PMC_CLOUD_BASE_URL } from "../constants";
import { fetchArticleDetails } from "./fetchArticleDetails";

jest.mock("axios");

const mockedAxios = axios as jest.Mocked<typeof axios>;
const outputDir = path.resolve(__dirname, "../output");
const cachedIDsFilePath = path.join(outputDir, "cache/Homo_sapiens.json");

describe("fetchArticleDetails", () => {
	const throttle = async <T>(fn: () => Promise<T>) => fn();
	const species = "Homo_sapiens";
	let logSpy: jest.SpyInstance;
	let errorSpy: jest.SpyInstance;

	function serve(articles: FakeArticle[], failingUrls: string[] = []) {
		mockedAxios.get.mockImplementation(fakePmcCloud(articles, failingUrls));
	}

	/** Returns the PMC IDs whose versions were looked up, in order. */
	function requestedIds(): string[] {
		return mockedAxios.get.mock.calls
			.map(([, config]) => (config?.params as { prefix?: string } | undefined)?.prefix)
			.filter((prefix) => prefix !== undefined)
			.map((prefix) => prefix.replace(/^PMC|\.$/g, ""));
	}

	function readCache(filePath = cachedIDsFilePath): string[] {
		return JSON.parse(fs.readFileSync(filePath, "utf-8"));
	}

	beforeEach(() => {
		jest.resetAllMocks();
		logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
		errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

		fs.mkdirSync(path.dirname(cachedIDsFilePath), { recursive: true });
		fs.writeFileSync(cachedIDsFilePath, JSON.stringify([]));
	});

	afterEach(() => {
		jest.restoreAllMocks();
		fs.rmSync(path.dirname(cachedIDsFilePath), { recursive: true, force: true });
	});

	it("caches every article retrieved or confirmed missing from the dataset", async () => {
		serve([{ pmcid: "PMC123456", version: 1 }]);

		await fetchArticleDetails(throttle, ["123456", "654321"], species);

		expect(readCache()).toEqual(["123456", "654321"]);
	});

	it("requests only the PMC Cloud Service, never the article text", async () => {
		serve([{ pmcid: "PMC123456", version: 1 }]);

		await fetchArticleDetails(throttle, ["123456"], species);

		expect(mockedAxios.get.mock.calls.map(([url]) => url)).toEqual([
			PMC_CLOUD_BASE_URL,
			`${PMC_CLOUD_BASE_URL}/metadata/PMC123456.1.json`,
		]);
	});

	it("does not cache an article whose retrieval failed, so the next run retries it", async () => {
		serve(
			[
				{ pmcid: "PMC123456", version: 1 },
				{ pmcid: "PMC654321", version: 1 },
			],
			[`${PMC_CLOUD_BASE_URL}/metadata/PMC654321.1.json`],
		);

		await fetchArticleDetails(throttle, ["123456", "654321"], species);

		expect(readCache()).toEqual(["123456"]);
	});

	it("saves the cache after each batch of 50, so an interrupted run resumes from the last one", async () => {
		const ids = Array.from({ length: 51 }, (_, index) => String(1000 + index));
		const bucket = fakePmcCloud([]);
		let cacheAtSecondBatch: string[] = [];
		mockedAxios.get.mockImplementation((async (url: string, config?: { params?: Record<string, unknown> }) => {
			if (config?.params?.prefix === `PMC${ids[50]}.`) {
				cacheAtSecondBatch = readCache();
			}

			return bucket(url, config);
		}) as typeof axios.get);

		await fetchArticleDetails(throttle, ids, species);

		expect(cacheAtSecondBatch).toEqual(ids.slice(0, 50));
		expect(readCache()).toEqual(ids);
	});

	it("keeps the previous cache when writing the new one fails part-way", async () => {
		fs.writeFileSync(cachedIDsFilePath, JSON.stringify(["111111"]));
		serve([]);
		const writeFile = fs.writeFileSync;
		// A full disk is an input/output failure the test cannot cause for real
		jest.spyOn(fs, "writeFileSync").mockImplementation((file, data) => {
			writeFile(file, String(data).slice(0, 5));
			throw new Error("ENOSPC: no space left on device, write");
		});

		await fetchArticleDetails(throttle, ["123456"], species);

		expect(readCache()).toEqual(["111111"]);
		expect(errorSpy).toHaveBeenCalledWith(
			"Error saving the article cache:",
			"ENOSPC: no space left on device, write",
			expect.objectContaining({ species }),
		);
	});

	it("skips a batch whose IDs are all cached", async () => {
		fs.writeFileSync(cachedIDsFilePath, JSON.stringify(["123456", "654321"]));
		serve([]);

		await fetchArticleDetails(throttle, ["123456", "654321"], species);

		expect(mockedAxios.get).not.toHaveBeenCalled();
		expect(logSpy).toHaveBeenCalledWith(expect.stringContaining("All IDs"));
	});

	it("fetches only the uncached IDs of a batch", async () => {
		fs.writeFileSync(cachedIDsFilePath, JSON.stringify(["123456"]));
		serve([{ pmcid: "PMC654321", version: 1 }]);

		await fetchArticleDetails(throttle, ["123456", "654321"], species);

		expect(requestedIds()).toEqual(["654321"]);
		expect(readCache()).toEqual(["123456", "654321"]);
	});

	it("logs the range of the whole batch when some of its IDs are cached", async () => {
		fs.writeFileSync(cachedIDsFilePath, JSON.stringify(["123456"]));
		serve([]);

		await fetchArticleDetails(throttle, ["123456", "654321"], species);

		expect(logSpy).toHaveBeenCalledWith("Fetching Homo sapiens article details for batch 1-2...");
	});

	it("logs a species name of more than two words without underscores", async () => {
		await fetchArticleDetails(throttle, [], "Saccharum_hybrid_cultivar");

		expect(logSpy).toHaveBeenCalledWith("No PMC IDs provided for Saccharum hybrid cultivar.");
	});

	it("fetches an article for each species it matches, not only the first", async () => {
		serve([{ pmcid: "PMC123456", version: 1 }]);

		await fetchArticleDetails(throttle, ["123456"], species);
		await fetchArticleDetails(throttle, ["123456"], "Mus_musculus");

		expect(requestedIds()).toEqual(["123456", "123456"]);
		expect(readCache()).toEqual(["123456"]);
		expect(readCache(path.join(outputDir, "cache/Mus_musculus.json"))).toEqual(["123456"]);
	});

	it("carries over IDs from the shared id.json only where the species already has the article's folder", async () => {
		const speciesDir = path.join(outputDir, species);
		const sharedCacheFilePath = path.join(outputDir, "cache/id.json");
		fs.rmSync(cachedIDsFilePath);
		fs.writeFileSync(sharedCacheFilePath, JSON.stringify(["123456", "654321"]));
		fs.mkdirSync(path.join(speciesDir, "PMC123456"), { recursive: true });
		serve([]);

		try {
			await fetchArticleDetails(throttle, ["123456", "654321"], species);
		} finally {
			fs.rmSync(speciesDir, { recursive: true, force: true });
		}

		expect(requestedIds()).toEqual(["654321"]);
		expect(readCache()).toEqual(["123456", "654321"]);
		expect(readCache(sharedCacheFilePath)).toEqual(["123456", "654321"]);
	});

	it("logs and makes no request for an empty ID list", async () => {
		await fetchArticleDetails(throttle, [], species);

		expect(mockedAxios.get).not.toHaveBeenCalled();
		expect(logSpy).toHaveBeenCalledWith(expect.stringContaining("No PMC IDs provided"));
	});
});
