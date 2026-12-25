import axios from "axios";
import { throttledQueue } from "throttled-queue";
import { ESEARCH_MAX_IDS, ESEARCH_MAX_RETRIES, EUTILS_REQUEST_TIMEOUT_MS } from "../constants";
import { searchArticlesBySpecies } from "./searchArticleBySpecies";

jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe("searchArticlesBySpecies", () => {
	type TestCase = {
		name: string;
		species: string;
		mockResponse?: { data: { esearchresult: { idlist: string[] } } };
		mockError?: Error;
		wantIds: string[];
		wantError?: boolean;
	};

	const throttle = async <T>(fn: () => Promise<T>) => fn();

	beforeEach(() => {
		jest.clearAllMocks();
		jest.spyOn(console, "warn").mockImplementation(() => {});
	});

	const testCases: TestCase[] = [
		{
			name: "returns array of PMC IDs when API call succeeds",
			species: "Homo sapiens",
			mockResponse: {
				data: {
					esearchresult: {
						idlist: ["PMC123456", "PMC654321"],
					},
				},
			},
			wantIds: ["PMC123456", "PMC654321"],
		},
		{
			name: "returns empty array when API call fails",
			species: "Invalid species",
			mockError: new Error("Network error"),
			wantIds: [],
			wantError: true,
		},
		{
			name: "returns empty array for species with no results",
			species: "Nonexistent species",
			mockResponse: {
				data: {
					esearchresult: {
						idlist: [],
					},
				},
			},
			wantIds: [],
		},
	];

	it.each(testCases)("$name", async ({ species, mockResponse, mockError, wantIds, wantError }) => {
		// Arrange
		if (mockError) {
			mockedAxios.get.mockRejectedValue(mockError);
		} else if (mockResponse) {
			mockedAxios.get.mockResolvedValue(mockResponse);
		}

		const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

		// Act
		const result = await searchArticlesBySpecies(throttle, species);

		// Assert
		expect(result).toEqual(wantIds);

		if (wantError && mockError) {
			expect(consoleErrorSpy).toHaveBeenCalledWith(
				"Error fetching articles:",
				mockError.message,
				expect.objectContaining({ species }),
			);
		}

		consoleErrorSpy.mockRestore();
	});

	it("limits the search to articles in the PMC Article Datasets", async () => {
		mockedAxios.get.mockResolvedValue({ data: { esearchresult: { idlist: [] } } });

		await searchArticlesBySpecies(throttle, "Homo_sapiens");

		const terms = mockedAxios.get.mock.calls.map(([url]) => new URL(url).searchParams.get("term"));
		expect(terms).toEqual(["Homo_sapiens[organism] AND (open_access[Filter] OR author_manuscript[Filter])"]);
	});

	describe("API key", () => {
		afterEach(() => {
			jest.restoreAllMocks();
		});

		/** Returns the `api_key` parameter sent when `NCBI_API_KEY` holds `key`, or null when none is sent. */
		async function requestedApiKey(key: string | undefined): Promise<string | null> {
			jest.replaceProperty(process, "env", { ...process.env, NCBI_API_KEY: key });
			mockedAxios.get.mockResolvedValue({ data: { esearchresult: { idlist: [] } } });
			await searchArticlesBySpecies(throttle, "Homo_sapiens");

			return new URL(mockedAxios.get.mock.calls[0]?.[0] ?? "").searchParams.get("api_key");
		}

		it("is sent with the search when NCBI_API_KEY is set", async () => {
			await expect(requestedApiKey("test-key")).resolves.toBe("test-key");
		});

		it("is sent without the line ending NCBI_API_KEY holds", async () => {
			await expect(requestedApiKey("test-key\r\n")).resolves.toBe("test-key");
		});

		it("is left out of the search when NCBI_API_KEY is not set", async () => {
			await expect(requestedApiKey(undefined)).resolves.toBeNull();
		});
	});

	it("sets a timeout so a stalled connection cannot hang the run", async () => {
		mockedAxios.get.mockResolvedValue({ data: { esearchresult: { idlist: [] } } });

		await searchArticlesBySpecies(throttle, "Homo_sapiens");

		expect(mockedAxios.get).toHaveBeenCalledWith(expect.any(String), { timeout: EUTILS_REQUEST_TIMEOUT_MS });
	});

	it.each([
		{
			name: "an ERROR message",
			data: { esearchresult: { ERROR: "Search Backend failed" } },
			want: "Search Backend failed",
		},
		{
			name: "an ERROR message beside an empty ID list",
			data: { esearchresult: { ERROR: "Search Backend failed", idlist: [], count: "0" } },
			want: "Search Backend failed",
		},
		{ name: "text that is not JSON", data: "<html>", want: "ESearch returned no ID list" },
	])("logs an error and returns no IDs when the reply holds $name", async ({ data, want }) => {
		const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
		mockedAxios.get.mockResolvedValue({ data });

		await expect(searchArticlesBySpecies(throttle, "Homo_sapiens")).resolves.toEqual([]);

		expect(consoleErrorSpy).toHaveBeenCalledWith("Error fetching articles:", want, { species: "Homo_sapiens" });
		consoleErrorSpy.mockRestore();
	});

	describe("when a request fails", () => {
		const { AxiosError, isAxiosError } = jest.requireActual<typeof import("axios")>("axios");

		/** Runs the search on a real queue, with its retry waits skipped. */
		async function searchWithRetries(): Promise<string[]> {
			const queue = throttledQueue({ maxRetries: ESEARCH_MAX_RETRIES });
			const search = searchArticlesBySpecies(queue, "Homo_sapiens");
			await jest.runAllTimersAsync();

			return await search;
		}

		/** Returns the error axios raises for a reply with the given HTTP status. */
		function httpError(status: number): Error {
			const message = `Request failed with status code ${status}`;

			return new AxiosError(message, undefined, undefined, undefined, { status } as never);
		}

		let errorSpy: jest.SpyInstance;

		beforeEach(() => {
			jest.useFakeTimers();
			errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
			mockedAxios.get.mockReset();
			mockedAxios.isAxiosError.mockImplementation(isAxiosError);
		});

		afterEach(() => {
			jest.useRealTimers();
			jest.restoreAllMocks();
		});

		it.each([
			{ name: "a dropped connection", failure: () => Promise.reject(new Error("socket hang up")) },
			{ name: "HTTP 429", failure: () => Promise.reject(httpError(429)) },
			{ name: "HTTP 500", failure: () => Promise.reject(httpError(500)) },
			{
				name: "an ERROR reply",
				failure: () => Promise.resolve({ data: { esearchresult: { ERROR: "Search Backend failed" } } }),
			},
		])("retries after $name and returns the IDs", async ({ failure }) => {
			mockedAxios.get
				.mockImplementationOnce(failure)
				.mockResolvedValueOnce({ data: { esearchresult: { idlist: ["123456"] } } });

			await expect(searchWithRetries()).resolves.toEqual(["123456"]);

			expect(errorSpy).not.toHaveBeenCalled();
		});

		it("stops at the retry limit and logs the request's own error", async () => {
			mockedAxios.get.mockRejectedValue(httpError(500));

			await expect(searchWithRetries()).resolves.toEqual([]);

			expect(mockedAxios.get).toHaveBeenCalledTimes(1 + ESEARCH_MAX_RETRIES);
			expect(errorSpy).toHaveBeenCalledWith("Error fetching articles:", "Request failed with status code 500", {
				species: "Homo_sapiens",
			});
		});

		it("does not repeat a request NCBI rejects as invalid", async () => {
			mockedAxios.get.mockRejectedValue(httpError(400));

			await expect(searchWithRetries()).resolves.toEqual([]);

			expect(mockedAxios.get).toHaveBeenCalledTimes(1);
		});
	});

	describe("when more articles match than one ESearch reply can hold", () => {
		/** PMC IDs, newest first, spread over a range wide enough to need several splits. */
		const allIds = Array.from({ length: ESEARCH_MAX_IDS * 3 }, (_, index) => String(13_900_000 - index * 300));
		let errorSpy: jest.SpyInstance;

		/** Serves ESearch as NCBI does: the full match count, but at most {@link ESEARCH_MAX_IDS} IDs. */
		function serveEsearch(ids: string[], failingRequest?: number) {
			let requests = 0;

			mockedAxios.get.mockImplementation(async (url) => {
				requests++;
				if (requests === failingRequest) {
					throw new Error("Request failed with status code 500");
				}

				const term = new URL(url).searchParams.get("term") ?? "";
				const range = /AND (\d+):(\d+)\[uid\]$/.exec(term);
				const matches = range
					? ids.filter((id) => Number(id) >= Number(range[1]) && Number(id) <= Number(range[2]))
					: ids;

				return {
					data: {
						esearchresult: { count: String(matches.length), idlist: matches.slice(0, ESEARCH_MAX_IDS) },
					},
				};
			});
		}

		beforeEach(() => {
			jest.spyOn(console, "log").mockImplementation(() => {});
			errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
		});

		afterEach(() => {
			jest.restoreAllMocks();
		});

		it("returns every matching ID once, newest first", async () => {
			serveEsearch(allIds);

			await expect(searchArticlesBySpecies(throttle, "Arabidopsis_thaliana")).resolves.toEqual(allIds);

			expect(errorSpy).not.toHaveBeenCalled();
		});

		it("makes a single request when the matches exactly fill one reply", async () => {
			serveEsearch(allIds.slice(0, ESEARCH_MAX_IDS));

			await expect(searchArticlesBySpecies(throttle, "Camelina_sativa")).resolves.toHaveLength(ESEARCH_MAX_IDS);

			expect(mockedAxios.get).toHaveBeenCalledTimes(1);
		});

		it("returns no IDs, rather than a partial list, when one range request fails", async () => {
			serveEsearch(allIds, 5);

			await expect(searchArticlesBySpecies(throttle, "Arabidopsis_thaliana")).resolves.toEqual([]);

			expect(errorSpy).toHaveBeenCalledWith("Error fetching articles:", "Request failed with status code 500", {
				species: "Arabidopsis_thaliana",
			});
		});

		it("stops with an error when a reply counts matches but lists none", async () => {
			mockedAxios.get.mockResolvedValue({ data: { esearchresult: { count: "20000", idlist: [] } } });

			await expect(searchArticlesBySpecies(throttle, "Arabidopsis_thaliana")).resolves.toEqual([]);

			expect(errorSpy).toHaveBeenCalledTimes(1);
			expect(mockedAxios.get.mock.calls.length).toBeLessThan(5);
		});

		it("logs the shortfall when the ranges hold fewer IDs than the search counted", async () => {
			const outOfRangeId = "99999999999";
			serveEsearch([outOfRangeId, ...allIds]);

			await expect(searchArticlesBySpecies(throttle, "Arabidopsis_thaliana")).resolves.toEqual(allIds);

			expect(errorSpy).toHaveBeenCalledWith(
				`Retrieved ${allIds.length} of ${allIds.length + 1} article IDs for Arabidopsis_thaliana.`,
			);
		});
	});
});
