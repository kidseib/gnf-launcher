import type { LocalGameCollection } from "@types";

import { db } from "../level";
import { levelKeys } from "./keys";

export const localCollectionsSublevel = db.sublevel<
  string,
  LocalGameCollection
>(levelKeys.localCollections, {
  valueEncoding: "json",
});
