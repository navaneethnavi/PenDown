# Makes the PWA icons in public/icons from the hexagon mark on the left of public/logo.png.
# Windows only (System.Drawing); run once from the repo root: powershell -File scripts/make-icons.ps1
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Bitmap]::FromFile((Resolve-Path 'public/logo.png'))

# Bounding box of the opaque pixels in the left part (the mark ends before the wordmark).
$minX = 999; $minY = 999; $maxX = -1; $maxY = -1
for ($x = 0; $x -lt 75; $x++) { for ($y = 0; $y -lt $src.Height; $y++) {
  if ($src.GetPixel($x, $y).A -gt 24) {
    if ($x -lt $minX) { $minX = $x }; if ($x -gt $maxX) { $maxX = $x }
    if ($y -lt $minY) { $minY = $y }; if ($y -gt $maxY) { $maxY = $y }
  } } }
Write-Output "mark: x $minX-$maxX, y $minY-$maxY"
$mark = New-Object System.Drawing.Rectangle $minX, $minY, ($maxX - $minX + 1), ($maxY - $minY + 1)

function Save-Icon([int]$size, [double]$fill, [string]$bg, [string]$out) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  if ($bg) { $g.Clear([System.Drawing.ColorTranslator]::FromHtml($bg)) } else { $g.Clear([System.Drawing.Color]::Transparent) }
  $scale = $size * $fill / [Math]::Max($mark.Width, $mark.Height)
  $w = $mark.Width * $scale; $h = $mark.Height * $scale
  $dest = New-Object System.Drawing.RectangleF (($size - $w) / 2), (($size - $h) / 2), $w, $h
  $g.DrawImage($src, $dest, $mark, [System.Drawing.GraphicsUnit]::Pixel)
  $g.Dispose()
  $bmp.Save((Join-Path (Resolve-Path 'public/icons') $out), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

Save-Icon 192 0.92 $null 'icon-192.png'
Save-Icon 512 0.92 $null 'icon-512.png'
Save-Icon 512 0.60 '#15171a' 'maskable-512.png'   # inside the maskable safe zone
Save-Icon 180 0.78 '#15171a' 'apple-touch-icon.png' # iOS shows no transparency
$src.Dispose()
