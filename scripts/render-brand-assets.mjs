#!/usr/bin/env node
/**
 * Renders the committed brand SVGs into the files electron-builder and the app
 * import at build time. This is intentionally font-free: every letter in the
 * SVGs is already outlined, so CI and a fresh checkout can rebuild the icons
 * without downloading a font.
 *
 * Run automatically by `npm run build` / packaging scripts and postinstall.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const sharp = require("sharp");
const pngToIcoModule = require("png-to-ico");
const pngToIco = pngToIcoModule.default ?? pngToIcoModule;

const MIDNIGHT = "#0B0D2A";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BRAND = path.join(ROOT, "brand");

const readSvg = (name) => {
  const file = path.join(BRAND, name);
  if (!existsSync(file)) {
    throw new Error(`Missing brand source ${file}. Restore brand/${name}.`);
  }
  return readFileSync(file);
};

const write = (relative, buffer) => {
  const target = path.join(ROOT, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, buffer);
  console.log(`rendered ${relative} (${buffer.length} bytes)`);
};

const png = (svg, width, height) =>
  sharp(svg).resize(width, height).png().toBuffer();

/** 24-bit BMP, bottom-up, as expected by the NSIS installer sidebar. */
const toBmp = async (svg, width, height) => {
  const { data } = await sharp(svg)
    .resize(width, height)
    .flatten({ background: MIDNIGHT })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixelSize = rowSize * height;
  const file = Buffer.alloc(54 + pixelSize);
  file.write("BM", 0);
  file.writeUInt32LE(54 + pixelSize, 2);
  file.writeUInt32LE(54, 10);
  file.writeUInt32LE(40, 14);
  file.writeInt32LE(width, 18);
  file.writeInt32LE(height, 22);
  file.writeUInt16LE(1, 26);
  file.writeUInt16LE(24, 28);
  file.writeUInt32LE(pixelSize, 34);
  file.writeInt32LE(2835, 38);
  file.writeInt32LE(2835, 42);
  for (let y = 0; y < height; y += 1) {
    const sourceRow = (height - 1 - y) * width * 3;
    const targetRow = 54 + y * rowSize;
    for (let x = 0; x < width; x += 1) {
      const source = sourceRow + x * 3;
      file[targetRow + x * 3] = data[source + 2] ?? 0;
      file[targetRow + x * 3 + 1] = data[source + 1] ?? 0;
      file[targetRow + x * 3 + 2] = data[source] ?? 0;
    }
  }
  return file;
};

/** Minimal ICNS container built from PNG members. */
const toIcns = (members) => {
  const entries = members.map(({ type, buffer }) => {
    const header = Buffer.alloc(8);
    header.write(type, 0, 4, "ascii");
    header.writeUInt32BE(buffer.length + 8, 4);
    return Buffer.concat([header, buffer]);
  });
  const header = Buffer.alloc(8);
  header.write("icns", 0, 4, "ascii");
  const body = Buffer.concat(entries);
  header.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([header, body]);
};

const run = async () => {
  const icon = readSvg("gnf-icon.svg");
  const sidebar = readSvg("gnf-sidebar.svg");

  write("build/icon.png", await png(icon, 512, 512));
  write("resources/icon.png", await png(icon, 512, 512));
  write("resources/tray-icon.png", await png(icon, 64, 64));
  write("resources/tray-icon-dark.png", await png(icon, 256, 256));

  for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
    write(`build/icons/${size}x${size}.png`, await png(icon, size, size));
  }

  write(
    "build/icon.ico",
    await pngToIco(
      await Promise.all(
        [16, 24, 32, 48, 64, 128, 256].map((size) => png(icon, size, size))
      )
    )
  );

  write(
    "build/icon.icns",
    toIcns(
      await Promise.all(
        [
          ["ic07", 128],
          ["ic08", 256],
          ["ic09", 512],
          ["ic10", 1024],
        ].map(async ([type, size]) => ({
          type,
          buffer: await png(icon, size, size),
        }))
      )
    )
  );

  write("build/installerSidebar.bmp", await toBmp(sidebar, 164, 314));
  console.log("GNF brand assets rendered.");
};

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
