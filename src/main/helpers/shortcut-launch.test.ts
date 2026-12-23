import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildInternetShortcutContent,
  encodeInternetShortcut,
} from "./protocol-registration.ts";

const link = "hydralauncher://run?shop=steam&objectId=1";
const expected = (icon: string) =>
  `[InternetShortcut]\r\nURL=${link}\r\nIconFile=${icon}\r\nIconIndex=0\r\n`;

describe("internet shortcut encoding", () => {
  it("writes ASCII content as UTF-8 with CRLF line endings", () => {
    const bytes = encodeInternetShortcut(link, String.raw`C:\icon.ico`);
    assert.deepEqual(
      bytes,
      Buffer.from(expected(String.raw`C:\icon.ico`), "utf8")
    );
  });

  it("writes non-ASCII content as UTF-16LE with a BOM", () => {
    const icon = "C:\\João\\icon.ico";
    const bytes = encodeInternetShortcut(link, icon);
    assert.equal(bytes.length % 2, 0);
    assert.deepEqual([...bytes.subarray(0, 2)], [0xff, 0xfe]);
    assert.equal(bytes.subarray(2).toString("utf16le"), expected(icon));
    assert.equal(
      buildInternetShortcutContent(link, icon).startsWith(
        "[InternetShortcut]\r\n"
      ),
      true
    );
  });
});
