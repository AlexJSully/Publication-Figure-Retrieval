import path from "node:path";
import { withPmcPrefix } from "./pmcId";

/** Directory holding the downloaded figures and the caches. */
export const OUTPUT_DIR = path.resolve(__dirname, "../output");

/** Returns the directory an article's figures are saved in for a species, given its ID with or without "PMC". */
export function articleOutputDir(species: string, pmcId: string): string {
	return path.join(OUTPUT_DIR, species, withPmcPrefix(pmcId));
}
