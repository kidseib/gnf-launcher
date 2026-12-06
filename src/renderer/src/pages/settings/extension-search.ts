/**
 * Extension search matching.
 *
 * People look for a save backup by calling it "save", "backup" or "sync", and
 * for a provider by a store name that only appears in its id. Matching the
 * plain words a person types against the metadata that already exists (name,
 * description, id, author, permissions, provider shops and capabilities) needs
 * no extra catalogue fields and keeps working for third-party plugins.
 */

export interface ExtensionSearchFields {
  id: string;
  name: string;
  description?: string | null;
  author?: string | null;
  permissions?: readonly string[];
  providers?: readonly {
    name?: string;
    shop?: string;
    actions?: readonly string[];
  }[];
  changelog?: string | null;
  /** SDK 4 save provider; its presence means the extension backs up saves. */
  hasSaveProvider?: boolean;
}

/**
 * Words a capability stands for, so "save" finds a provider whose permission is
 * `saves:manage` and "backup" finds `saves:hooks`.
 */
const CAPABILITY_SYNONYMS: Record<string, string[]> = {
  save: ["saves", "snapshot", "backup", "sync"],
  saves: ["save", "snapshot", "backup", "sync"],
  backup: ["save", "saves", "snapshot", "sync"],
  sync: ["save", "saves", "snapshot", "backup"],
  snapshot: ["save", "saves", "backup"],
};

const normalize = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Permission scopes are `area:verb`; the area is the purpose people search. */
const permissionArea = (permission: string) =>
  normalize(permission.split(":")[0] ?? "");

export const extensionSearchText = (fields: ExtensionSearchFields): string => {
  const parts: string[] = [
    fields.id,
    fields.name,
    fields.description ?? "",
    fields.author ?? "",
    fields.changelog ?? "",
    ...(fields.permissions ?? []).flatMap((permission) => [
      permission,
      permissionArea(permission),
    ]),
  ];
  if (fields.hasSaveProvider) parts.push("save provider");
  for (const provider of fields.providers ?? []) {
    parts.push(provider.name ?? "", provider.shop ?? "");
    parts.push(...(provider.actions ?? []));
  }
  return normalize(parts.join(" "));
};

/**
 * Every typed word must match the extension's text or a synonym of it, so a
 * second word narrows the list instead of widening it.
 */
export const matchesExtensionSearch = (
  query: string,
  fields: ExtensionSearchFields
): boolean => {
  const words = normalize(query).split(" ").filter(Boolean);
  if (words.length === 0) return true;

  const text = extensionSearchText(fields);
  return words.every((word) => {
    if (text.includes(word)) return true;
    const synonyms = CAPABILITY_SYNONYMS[word];
    if (!synonyms || synonyms.length === 0) return false;
    return synonyms.some((synonym) => text.includes(synonym));
  });
};
