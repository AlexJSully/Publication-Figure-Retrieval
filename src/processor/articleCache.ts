import fs from "node:fs";
import path from "node:path";
import { OUTPUT_DIR, articleOutputDir } from "../utils/outputPaths";

/** Directory holding one cache file per species. */
const cacheDir = path.join(OUTPUT_DIR, "cache");

/** Creates the cache directory when it is missing. */
export function createCacheDir(): void {
	fs.mkdirSync(cacheDir, { recursive: true });
}

/**
 * Returns the IDs of the species' articles handled on earlier runs, in the order they were handled.
 *
 * A species without its own cache file starts from `id.json`, a cache shared by all species, keeping only the IDs
 * whose figure folder exists for this species.
 */
export function readCache(species: string): Set<string> {
	const filePath = cacheFilePath(species);
	if (fs.existsSync(filePath)) {
		return new Set<string>(JSON.parse(fs.readFileSync(filePath, "utf-8")));
	}

	const sharedFilePath = cacheFilePath("id");
	if (!fs.existsSync(sharedFilePath)) return new Set();

	const sharedIDs: string[] = JSON.parse(fs.readFileSync(sharedFilePath, "utf-8"));

	return new Set(sharedIDs.filter((id) => fs.existsSync(articleOutputDir(species, id))));
}

/**
 * Saves the species' cached IDs as a JSON array. The cache directory must exist.
 *
 * The array is written to a temporary file that then replaces the cache, so a write that stops part-way leaves the
 * previous cache readable.
 */
export function writeCache(species: string, cachedIDs: Set<string>): void {
	const filePath = cacheFilePath(species);
	const temporaryFilePath = `${filePath}.tmp`;

	fs.writeFileSync(temporaryFilePath, JSON.stringify([...cachedIDs], null, 2));
	fs.renameSync(temporaryFilePath, filePath);
}

/** Returns the path of a cache file, given its name without the extension. */
function cacheFilePath(name: string): string {
	return path.join(cacheDir, `${name}.json`);
}
