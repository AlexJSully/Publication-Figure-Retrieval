import path from "node:path";
import { IMAGE_EXTENSION_PATTERN, IMAGE_EXTENSION_PRIORITY, PMC_CLOUD_BUCKET } from "../constants";
import type { ArticleMetadata } from "../types";

/** An image object in the PMC Cloud Service bucket. */
export interface ImageObject {
	/** Object key, "<pmcid>.<version>/<fileName>". */
	key: string;
	/** File name, without any directory part. */
	fileName: string;
	/** Expected hex MD5 digest, or null when the metadata lists none. */
	md5: string | null;
}

/**
 * Returns the images listed in the metadata's media URLs, keeping one file per figure by extension priority.
 * Media outside the bucket or outside the article version's own prefix is ignored.
 */
export function selectImages(metadata: ArticleMetadata): ImageObject[] {
	const versionPrefix = `${metadata.pmcid}.${metadata.version}/`;
	const figures = new Map<string, ImageObject>();

	for (const mediaUrl of metadata.media_urls ?? []) {
		const image = parseImageUrl(mediaUrl, versionPrefix);
		if (!image) continue;

		const extension = path.extname(image.fileName);
		const baseName = path.basename(image.fileName, extension);
		const current = figures.get(baseName);

		if (!current || extensionPriority(image.fileName) < extensionPriority(current.fileName)) {
			figures.set(baseName, image);
		}
	}

	return [...figures.values()];
}

/** Returns the image object an S3 media URL names, or undefined when it is not an image under `versionPrefix`. */
function parseImageUrl(mediaUrl: string, versionPrefix: string): ImageObject | undefined {
	let url: URL;
	try {
		url = new URL(mediaUrl);
	} catch {
		return undefined;
	}

	if (url.protocol !== "s3:" || url.hostname !== PMC_CLOUD_BUCKET) return undefined;

	const key = url.pathname.slice(1);
	if (!key.startsWith(versionPrefix)) return undefined;

	const fileName = key.slice(versionPrefix.length);
	// Rejects a name that a POSIX or Win32 path would split into directories or a drive
	const isBareFileName = fileName === path.posix.basename(fileName) && fileName === path.win32.basename(fileName);
	if (!isBareFileName || !IMAGE_EXTENSION_PATTERN.test(fileName)) return undefined;

	return { key, fileName, md5: url.searchParams.get("md5") };
}

/** Returns the priority of a file's image extension; lower numbers are preferred. */
function extensionPriority(fileName: string): number {
	return IMAGE_EXTENSION_PRIORITY[path.extname(fileName).slice(1).toLowerCase()] ?? Number.MAX_SAFE_INTEGER;
}
