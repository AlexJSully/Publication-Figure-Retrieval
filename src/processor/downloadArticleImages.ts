import axios from "axios";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PMC_CLOUD_BASE_URL, PMC_CLOUD_REQUEST_TIMEOUT_MS } from "../constants";
import type { ThrottleFunction } from "../types";
import { getErrorMessage } from "../utils/getErrorMessage";
import { assertValidPmcId } from "../utils/pmcId";
import { fetchArticleMetadata } from "./fetchArticleMetadata";
import { type ImageObject, selectImages } from "./selectImages";

/**
 * Downloads the figure images of a PMC article from the PMC Cloud Service into `outputDir`.
 *
 * Images are taken from the media files listed in the latest article version's metadata. Where one figure exists
 * in several formats, only the highest-priority extension is downloaded. Each image is checked against the MD5
 * digest the metadata lists for it, and only verified images are written.
 *
 * @param throttle - Throttling function to limit the metadata request rate
 * @param pmcId - PMC ID of the article (with or without "PMC" prefix)
 * @param outputDir - Directory where images will be saved; created only when an image is written
 * @returns Promise that resolves with the file names of the images written
 * @throws Error if the PMC ID is not "PMC" followed by digits, or digits alone
 * @throws ArticleNotInDatasetError if the article has no version in the PMC Article Datasets
 * @throws Error if the metadata cannot be fetched, or if any image fails to download or verify
 *
 * @see https://pmc-oa-opendata.s3.amazonaws.com/README.txt
 * @see https://pmc.ncbi.nlm.nih.gov/tools/pmcaws/
 */
export async function downloadArticleImages(
	throttle: ThrottleFunction,
	pmcId: string,
	outputDir: string,
): Promise<string[]> {
	assertValidPmcId(pmcId);

	console.log(`Fetching metadata for ${pmcId}...`);
	const metadata = await throttle(async () => await fetchArticleMetadata(pmcId));
	const images = selectImages(metadata);

	if (images.length === 0) {
		console.log(`No images found for ${pmcId}.`);
		return [];
	}

	const written: string[] = [];

	for (const image of images) {
		try {
			await downloadImage(image, outputDir);
			written.push(image.fileName);
			console.log(`Downloaded image: ${image.fileName}`);
		} catch (error: unknown) {
			console.error(`Failed to download image ${image.fileName} for ${pmcId}: ${getErrorMessage(error)}`);
		}
	}

	const failedCount = images.length - written.length;
	if (failedCount > 0) {
		throw new Error(`${failedCount} of ${images.length} images failed for ${pmcId}`);
	}

	console.log(`Successfully downloaded ${written.length} images for ${pmcId}.`);
	return written;
}

/** Downloads one image, verifies its MD5 digest, and writes it to `outputDir`. */
async function downloadImage(image: ImageObject, outputDir: string): Promise<void> {
	if (!image.md5) {
		throw new Error("the metadata lists no MD5 digest to verify against");
	}

	const response = await axios.get<Buffer>(`${PMC_CLOUD_BASE_URL}/${image.key}`, {
		responseType: "arraybuffer",
		timeout: PMC_CLOUD_REQUEST_TIMEOUT_MS,
	});
	const content = response.data;
	const digest = crypto.createHash("md5").update(content).digest("hex");

	if (digest !== image.md5) {
		throw new Error(`MD5 mismatch (expected ${image.md5}, got ${digest})`);
	}

	fs.mkdirSync(outputDir, { recursive: true });
	fs.writeFileSync(path.join(outputDir, image.fileName), content);
}
