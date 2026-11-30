import { readdir } from "node:fs/promises";
import type { ItchDirectoryReader } from "./itch-executable";

export const createNodeItchDirectoryReader = (): ItchDirectoryReader => ({
  async readDir(directory) {
    const entries = await readdir(directory, { withFileTypes: true });

    return entries.map((entry) => ({
      name: entry.name,
      isDirectory: entry.isDirectory(),
    }));
  },
});
