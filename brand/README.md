# GNF brand assets

**GNF Launcher** · **Your games. Finally found.**

Everything in this folder is original to GNF. The vectors in the root are the
source of truth. `npm run brand:render` generates the packaged icons from them;
`exports/` is an optional local preview folder and is not tracked.

## Palette

| Name            | Hex       | Use                                     |
| --------------- | --------- | --------------------------------------- |
| Electric purple | `#7B2CFF` | primary glow, gradients, focus          |
| Sapphire blue   | `#0B6BFF` | secondary gradient, links, cool accents |
| Neon pink       | `#FF2D9B` | emphasis, "Found", glitches             |
| Midnight        | `#0B0D2A` | background base                         |
| Ice white       | `#E9F2FF` | primary text, letter cores              |

Keep body text ice white on midnight for readability. Neon pink is an accent,
not a text color for long copy.

## Files

| File               | Purpose                                             |
| ------------------ | --------------------------------------------------- |
| `gnf-icon.svg`     | app icon (squircle, GNF + play button)              |
| `gnf-mark.svg`     | compact "G" mark for 14–28 px badges                |
| `gnf-logo.svg`     | primary horizontal lockup + tagline                 |
| `gnf-wordmark.svg` | GamesNotFound wordmark + tagline                    |
| `gnf-banner.svg`   | 1280×640 README/social banner                       |
| `gnf-sidebar.svg`  | 164×314 NSIS installer sidebar                      |
| `exports/*.png`    | optional local previews; not tracked or regenerated |

The packaged app consumes generated `build/icon.png`, `build/icon.ico`,
`build/icon.icns`, `build/icons/*.png`, `build/installerSidebar.bmp`,
`resources/icon.png` and `resources/tray-icon.png`. These are produced from the
SVGs by `npm run brand:render` during install and before packaging; they are not
tracked, so the repository never carries large binary duplicates.

## Usage

- Keep clear space around the lockup of at least the height of the "G".
- Use the icon on midnight or transparent dark surfaces. Do not recolor it.
- Use `gnf-mark.svg` for compact slots; the horizontal wordmark is unreadable
  below 32 px.
- Do not stretch, outline or add drop shadows to the wordmark.
- The tagline is set in title case: **Your games. Finally found.**
- The short name is **GNF**; the product name is **GNF Launcher**; the company
  name is **GamesNotFound**.

## Regenerate

The SVGs are the hand-maintained source. Edit them directly, then:

```bash
npm run brand:render
```

`brand:render` writes the PNG/ICO/ICNS/BMP outputs into `build/` and `resources/`
from the committed vectors. It does not touch the network, does not write the
optional `exports/` previews, and does not need a font: every wordmark and
tagline letter is already outlined.

The wordmark and tagline outlines were originally created with
[Russo One](https://fonts.google.com/specimen/Russo+One) (SIL Open Font
License 1.1). No font file is redistributed.
