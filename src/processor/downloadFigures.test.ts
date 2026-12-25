import axios from "axios";
import fs from "fs";
import path from "path";
import { fakePmcCloud } from "../__fixtures__/pmcCloud";
import { PMC_CLOUD_BASE_URL } from "../constants";
import type { ThrottleFunction } from "../types";
import { downloadFigures } from "./downloadFigures";

jest.mock("axios");

const mockedAxios = axios as jest.Mocked<typeof axios>;

describe("downloadFigures", () => {
	const throttle: ThrottleFunction = <T>(fn: () => Promise<T>) => fn();
	const species = "Test_downloadFigures";
	const speciesDir = path.resolve(__dirname, "../output", species);
	let errorSpy: jest.SpyInstance;

	beforeEach(() => {
		jest.resetAllMocks();
		jest.spyOn(console, "log").mockImplementation(() => {});
		errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
	});

	afterEach(() => {
		jest.restoreAllMocks();
		fs.rmSync(speciesDir, { recursive: true, force: true });
	});

	it.each([{ id: "123456" }, { id: "PMC123456" }])(
		"saves the images of $id under its PMC-prefixed ID and reports the ID as given",
		async ({ id }) => {
			mockedAxios.get.mockImplementation(
				fakePmcCloud([{ pmcid: "PMC123456", version: 1, files: { "gr1.jpg": "image" } }]) as typeof axios.get,
			);

			await expect(downloadFigures(throttle, [id], species)).resolves.toEqual([id]);

			expect(fs.readFileSync(path.join(speciesDir, "PMC123456", "gr1.jpg"), "utf-8")).toBe("image");
		},
	);

	it("resolves, after every download settles, with the articles retrieved or confirmed missing from the dataset", async () => {
		const failingMetadataUrl = `${PMC_CLOUD_BASE_URL}/metadata/PMC777.1.json`;
		mockedAxios.get.mockImplementation(
			fakePmcCloud(
				[
					{ pmcid: "PMC777", version: 1 },
					{ pmcid: "PMC123456", version: 1 },
				],
				[failingMetadataUrl],
			) as typeof axios.get,
		);

		const handled = await downloadFigures(throttle, ["777", "404", "123456"], species);

		expect(handled).toEqual(["404", "123456"]);
		expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Failed to download article images for PMC777"), {
			pmcId: "PMC777",
			species,
		});
	});

	it("skips an invalid ID without a request and still processes the rest", async () => {
		mockedAxios.get.mockImplementation(fakePmcCloud([{ pmcid: "PMC123456", version: 1 }]) as typeof axios.get);

		await expect(downloadFigures(throttle, ["../1", "123456"], species)).resolves.toEqual(["123456"]);

		expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Invalid PMC ID"), expect.anything());
	});
});
