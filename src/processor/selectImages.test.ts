import { md5Of, mediaUrl } from "../__fixtures__/pmcCloud";
import { selectImages } from "./selectImages";

describe("selectImages", () => {
	/** Returns the file names selected from an article version listing the given media URLs. */
	function selectedNames(mediaUrls: string[]): string[] {
		return selectImages({ pmcid: "PMC123", version: 1, media_urls: mediaUrls }).map((image) => image.fileName);
	}

	it("selects an image with the .tif extension", () => {
		expect(selectedNames([mediaUrl("PMC123", 1, "s001.tif", md5Of("tif"))])).toEqual(["s001.tif"]);
	});

	it("prefers a .jpg over a .tif of the same figure, whichever is listed first", () => {
		const tif = mediaUrl("PMC123", 1, "gr1.tif", md5Of("tif"));
		const jpg = mediaUrl("PMC123", 1, "gr1.jpg", md5Of("jpg"));

		expect(selectedNames([tif, jpg])).toEqual(["gr1.jpg"]);
		expect(selectedNames([jpg, tif])).toEqual(["gr1.jpg"]);
	});

	it("ignores a media URL that cannot be parsed and keeps the rest", () => {
		expect(selectedNames(["not a url.jpg", mediaUrl("PMC123", 1, "gr1.jpg", md5Of("jpg"))])).toEqual(["gr1.jpg"]);
	});
});
