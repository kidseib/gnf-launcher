import {
  createLibraryCollection,
  deleteLibraryCollection,
  getLibraryCollections,
  renameLibraryCollection,
} from "@main/services/local-collections";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";
import { registerEvent } from "../register-event";

registerEvent("getLibraryCollections", async (event) => {
  assertTrustedRendererSender(event, {
    errorMessage: "collections-ipc-untrusted",
  });
  return getLibraryCollections();
});

registerEvent("createLibraryCollection", async (event, name: unknown) => {
  assertTrustedRendererSender(event, {
    errorMessage: "collections-ipc-untrusted",
  });
  if (typeof name !== "string")
    throw new Error("game/collection-name-required");
  return createLibraryCollection(name);
});

registerEvent(
  "renameLibraryCollection",
  async (event, id: unknown, name: unknown) => {
    assertTrustedRendererSender(event, {
      errorMessage: "collections-ipc-untrusted",
    });
    if (typeof id !== "string" || typeof name !== "string") {
      throw new Error("game/collection-name-required");
    }
    return renameLibraryCollection(id, name);
  }
);

registerEvent("deleteLibraryCollection", async (event, id: unknown) => {
  assertTrustedRendererSender(event, {
    errorMessage: "collections-ipc-untrusted",
  });
  if (typeof id !== "string") throw new Error("game/collection-not-found");
  await deleteLibraryCollection(id);
});
