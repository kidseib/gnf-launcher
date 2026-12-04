param(
  [Parameter(Mandatory)][string]$Executable,
  [Parameter(Mandatory)][string]$ExpectedIcon
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$windowIcon = [System.Drawing.Icon]::ExtractAssociatedIcon((Resolve-Path $Executable).Path)
if ($null -eq $windowIcon) { throw "Could not extract an icon from $Executable" }
$reference = [System.Drawing.Icon]::new((Resolve-Path $ExpectedIcon).Path, $windowIcon.Size)
try {
  $actual = $windowIcon.ToBitmap()
  $expected = $reference.ToBitmap()
  try {
    $total = 0
    $pixels = 0
    for ($y = 0; $y -lt $actual.Height; $y++) {
      for ($x = 0; $x -lt $actual.Width; $x++) {
        $a = $actual.GetPixel($x, $y)
        $e = $expected.GetPixel($x, $y)
        if ($a.A -lt 128 -and $e.A -lt 128) { continue }
        $total += [Math]::Abs($a.R - $e.R) + [Math]::Abs($a.G - $e.G) + [Math]::Abs($a.B - $e.B)
        $pixels++
      }
    }
    # Windows may choose or scale a different icon resolution.
    if ($pixels -eq 0 -or ($total / (3 * $pixels)) -gt 25) {
      throw "$Executable does not contain the expected GNF icon"
    }
    Write-Host "Verified GNF icon in $Executable"
  } finally {
    $actual.Dispose()
    $expected.Dispose()
  }
} finally {
  $reference.Dispose()
  $windowIcon.Dispose()
}
