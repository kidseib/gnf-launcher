export const MAX_COLLECTION_NAME_LENGTH = 100;

export const normalizeCollectionName = (
  name: unknown,
  maxLength = MAX_COLLECTION_NAME_LENGTH
): string => {
  if (typeof name !== "string")
    throw new Error("game/collection-name-required");
  const trimmed = name.trim();
  if (!trimmed) throw new Error("game/collection-name-required");
  if (trimmed.length > maxLength) {
    throw new Error("game/collection-name-too-long");
  }
  return trimmed;
};

export const assertUniqueCollectionName = <
  T extends { id: string; name: string },
>(
  collections: readonly T[],
  name: string,
  exceptId?: string
) => {
  const normalized = name.trim().toLocaleLowerCase();
  if (
    collections.some(
      (collection) =>
        collection.id !== exceptId &&
        collection.name.trim().toLocaleLowerCase() === normalized
    )
  ) {
    throw new Error("game/collection-name-already-in-use");
  }
};
