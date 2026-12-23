/**
 * Helpers for the shop description HTML shown on the game page.
 *
 * Steam descriptions sometimes contain tab characters, for example in score
 * lists such as "•\t98/100". Upstream Hydra 5 normalizes them to a single
 * space so the description does not draw a wide gap (794e9bca5). The DOM
 * renderer below keeps `<center>`, `align="center"`, `style="text-align:
 * center"` and `<br>` as HTML; only tabs need normalizing.
 */
export const normalizeDescriptionHtml = (html: string): string =>
  html.replaceAll("\t", " ").replace(/&#(?:0*9|x0*9);/gi, " ");

export interface DescriptionElement {
  tagName?: string | null;
  getAttribute?: (name: string) => string | null;
  parentElement?: DescriptionElement | null;
}

/**
 * Whether the element sits in a centered block: `<center>`, `align="center"`
 * or an inline `text-align: center` style, like upstream's `is_centered`
 * (7b30df1e4). The game page forces description media to `display: block`,
 * which ignores text alignment, so centered screenshots need auto margins.
 */
export const isCenteredDescriptionElement = (
  element: DescriptionElement | null | undefined
): boolean => {
  for (let current = element; current; current = current.parentElement) {
    const tagName = (current.tagName ?? "").toLowerCase();
    if (tagName === "center") return true;

    const align = current.getAttribute?.("align")?.trim().toLowerCase();
    if (align === "center") return true;

    const style = current.getAttribute?.("style");
    if (
      style &&
      style.replace(/\s+/g, "").toLowerCase().includes("text-align:center")
    ) {
      return true;
    }
  }

  return false;
};
