import axios from "axios";
import { fakePmcCloud } from "../__fixtures__/pmcCloud";
import { PMC_CLOUD_BASE_URL } from "../constants";
import { ArticleNotInDatasetError, fetchArticleMetadata, withPmcPrefix } from "./fetchArticleMetadata";

jest.mock("axios");

const mockedAxios = axios as jest.Mocked<typeof axios>;

describe("fetchArticleMetadata", () => {
	beforeEach(() => {
		jest.resetAllMocks();
	});

	it("returns the metadata of the highest article version", async () => {
		mockedAxios.get.mockImplementation(
			fakePmcCloud([
				{ pmcid: "PMC123", version: 1, files: { "first.jpg": "first" } },
				{ pmcid: "PMC123", version: 2, files: { "old.jpg": "old" } },
				{ pmcid: "PMC123", version: 10, files: { "new.jpg": "new" } },
			]) as typeof axios.get,
		);

		const metadata = await fetchArticleMetadata("PMC123");

		expect(metadata.version).toBe(10);
		expect(metadata.media_urls).toEqual([expect.stringContaining("PMC123.10/new.jpg")]);
		expect(mockedAxios.get).toHaveBeenCalledWith(
			`${PMC_CLOUD_BASE_URL}/metadata/PMC123.10.json`,
			expect.anything(),
		);
	});

	it("lists versions under the PMC-prefixed ID when given digits only", async () => {
		mockedAxios.get.mockImplementation(fakePmcCloud([{ pmcid: "PMC123", version: 1 }]) as typeof axios.get);

		const metadata = await fetchArticleMetadata("123");

		expect(metadata.pmcid).toBe("PMC123");
		expect(mockedAxios.get).toHaveBeenCalledWith(
			PMC_CLOUD_BASE_URL,
			expect.objectContaining({ params: expect.objectContaining({ prefix: "PMC123." }) }),
		);
	});

	it("rejects with ArticleNotInDatasetError when the article has no versions", async () => {
		mockedAxios.get.mockImplementation(fakePmcCloud([{ pmcid: "PMC999", version: 1 }]) as typeof axios.get);

		const result = fetchArticleMetadata("PMC123");

		await expect(result).rejects.toBeInstanceOf(ArticleNotInDatasetError);
		await expect(result).rejects.toThrow("Article PMC123 is not in the PMC Article Datasets");
	});

	it("rejects with the request failure when the metadata cannot be fetched", async () => {
		mockedAxios.get.mockImplementation(
			fakePmcCloud(
				[{ pmcid: "PMC123", version: 1 }],
				[`${PMC_CLOUD_BASE_URL}/metadata/PMC123.1.json`],
			) as typeof axios.get,
		);

		await expect(fetchArticleMetadata("PMC123")).rejects.toThrow(
			"Failed to fetch metadata for PMC123: Request failed with status code 500",
		);
	});

	it("keeps the original error as the cause of a failed request", async () => {
		const requestError = new Error("socket hang up");
		mockedAxios.get.mockRejectedValue(requestError);

		await expect(fetchArticleMetadata("PMC123")).rejects.toHaveProperty("cause", requestError);
	});

	it.each([
		{ field: "article", metadataClaims: { pmcid: "PMC999" }, want: "names PMC999.1, not PMC123.1" },
		{ field: "version", metadataClaims: { version: 2 }, want: "names PMC123.2, not PMC123.1" },
	])("rejects metadata naming a different $field than the one requested", async ({ metadataClaims, want }) => {
		mockedAxios.get.mockImplementation(
			fakePmcCloud([{ pmcid: "PMC123", version: 1, metadataClaims }]) as typeof axios.get,
		);

		await expect(fetchArticleMetadata("PMC123")).rejects.toThrow(want);
	});

	it.each([
		{ name: "path traversal", pmcId: "../PMC1" },
		{ name: "a path separator", pmcId: "PMC1/../2" },
		{ name: "an empty string", pmcId: "" },
		{ name: "a non-string value", pmcId: ["123"] as unknown as string },
	])("rejects a PMC ID containing $name before any request", async ({ pmcId }) => {
		await expect(fetchArticleMetadata(pmcId)).rejects.toThrow("Invalid PMC ID");

		expect(mockedAxios.get).not.toHaveBeenCalled();
	});
});

describe("withPmcPrefix", () => {
	it.each([
		{ id: "123", want: "PMC123" },
		{ id: "PMC123", want: "PMC123" },
	])("returns $want for $id", ({ id, want }) => {
		expect(withPmcPrefix(id)).toBe(want);
	});
});
