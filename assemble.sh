#!/bin/sh
set -eu
cd "$(dirname "$0")"
output=hydralauncher-4.4.1.AppImage
temporary=$(mktemp "./.$output.XXXXXX")
trap 'rm -f "$temporary"' EXIT
cat hydra.AppImage.part-00 hydra.AppImage.part-01 hydra.AppImage.part-02 hydra.AppImage.part-03 > "$temporary"
printf '%s  %s\n' 'ac9e9a79881221d72db502999b3405322aee77fdd54834447ef947ba048ba33b' "$temporary" | sha256sum -c
chmod +x "$temporary"
mv -f "$temporary" "$output"
printf 'Ready to run %s\n' "$output"
