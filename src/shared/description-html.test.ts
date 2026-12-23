import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { JSDOM } from "jsdom";

import {
  isCenteredDescriptionElement,
  normalizeDescriptionHtml,
} from "./description-html.js";

describe("normalizeDescriptionHtml", () => {
  it("turns literal tabs into single spaces", () => {
    assert.equal(
      normalizeDescriptionHtml("•\t98/100<br>•\t9/10"),
      "• 98/100<br>• 9/10"
    );
  });

  it("turns numeric tab entities into single spaces", () => {
    assert.equal(
      normalizeDescriptionHtml("•&#9;98/100<br>•&#x9;9/10<br>•&#X09;1/10"),
      "• 98/100<br>• 9/10<br>• 1/10"
    );
  });

  it("keeps other markup, entities and line breaks unchanged", () => {
    const html =
      '<p style="text-align: center"><img src="https://example.com/a.png"></p><p>Line 1<br>Line 2 &amp; more</p>';
    assert.equal(normalizeDescriptionHtml(html), html);
  });
});

describe("isCenteredDescriptionElement", () => {
  const centered = (html: string) => {
    const document = new JSDOM(html).window.document;
    return document.querySelector("img, video")!;
  };

  it("recognizes a center wrapper and center attributes", () => {
    assert.equal(
      isCenteredDescriptionElement(
        centered("<center><img src='a.png'></center>")
      ),
      true
    );
    assert.equal(
      isCenteredDescriptionElement(
        centered("<p align='center'><img src='a.png'></p>")
      ),
      true
    );
    assert.equal(
      isCenteredDescriptionElement(
        centered("<div align='CENTER'><video poster='a.avif'></video></div>")
      ),
      true
    );
  });

  it("recognizes inline text-align: center on any ancestor", () => {
    assert.equal(
      isCenteredDescriptionElement(
        centered(
          '<p class="bb_paragraph" style="text-align: center"><span class="bb_img_ctn"><img src="a.png"></span></p>'
        )
      ),
      true
    );
    assert.equal(
      isCenteredDescriptionElement(
        centered("<div style='TEXT-ALIGN :  Center'><img src='a.png'></div>")
      ),
      true
    );
  });

  it("leaves uncentered and left-aligned media alone", () => {
    assert.equal(
      isCenteredDescriptionElement(centered("<p><img src='a.png'></p>")),
      false
    );
    assert.equal(
      isCenteredDescriptionElement(
        centered('<div style="text-align:left"><img src="a.png"></div>')
      ),
      false
    );
  });
});
