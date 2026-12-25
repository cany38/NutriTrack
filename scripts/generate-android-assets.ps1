Add-Type -AssemblyName System.Drawing

$root = (Get-Item "$PSScriptRoot\..").FullName
$sourcePath = Join-Path $root "public\logo.jpg"
if (-not (Test-Path $sourcePath)) {
    Write-Error "Source logo not found at $sourcePath"
    exit 1
}

$sourceImg = [System.Drawing.Image]::FromFile($sourcePath)
$bgColor = [System.Drawing.ColorTranslator]::FromHtml("#04070b")

function Save-Image {
    param(
        [System.Drawing.Bitmap]$bmp,
        [string]$destPath
    )
    $dir = Split-Path $destPath
    if (-not (Test-Path $dir)) {
        New-Item -ItemType Directory -Force -Path $dir | Out-Null
    }
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    [System.IO.File]::WriteAllBytes($destPath, $ms.ToArray())
    $ms.Dispose()
    Write-Host "Created: $destPath ($($bmp.Width)x$($bmp.Height))"
}

function Create-LauncherIcon {
    param([int]$size, [string]$destPath)
    $target = New-Object System.Drawing.Bitmap $size, $size
    $g = [System.Drawing.Graphics]::FromImage($target)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear($bgColor)
    $g.DrawImage($sourceImg, 0, 0, $size, $size)
    $g.Dispose()
    Save-Image $target $destPath
    $target.Dispose()
}

function Create-RoundLauncherIcon {
    param([int]$size, [string]$destPath)
    $target = New-Object System.Drawing.Bitmap $size, $size
    $g = [System.Drawing.Graphics]::FromImage($target)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)
    
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddEllipse(0, 0, $size, $size)
    $g.SetClip($path)
    $g.Clear($bgColor)
    $g.DrawImage($sourceImg, 0, 0, $size, $size)
    $path.Dispose()
    $g.Dispose()
    Save-Image $target $destPath
    $target.Dispose()
}

function Create-ForegroundIcon {
    param([int]$canvasSize, [string]$destPath)
    $target = New-Object System.Drawing.Bitmap $canvasSize, $canvasSize
    $g = [System.Drawing.Graphics]::FromImage($target)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear($bgColor)
    
    $logoSize = [Math]::Round($canvasSize * 0.72)
    $offset = [Math]::Round(($canvasSize - $logoSize) / 2)
    $g.DrawImage($sourceImg, $offset, $offset, $logoSize, $logoSize)
    $g.Dispose()
    Save-Image $target $destPath
    $target.Dispose()
}

function Create-Splash {
    param([int]$width, [int]$height, [string]$destPath)
    $target = New-Object System.Drawing.Bitmap $width, $height
    $g = [System.Drawing.Graphics]::FromImage($target)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear($bgColor)
    
    $minDim = [Math]::Min($width, $height)
    $logoSize = [Math]::Max(140, [Math]::Min(400, [Math]::Round($minDim * 0.45)))
    $offsetX = [Math]::Round(($width - $logoSize) / 2)
    $offsetY = [Math]::Round(($height - $logoSize) / 2)
    
    $g.DrawImage($sourceImg, $offsetX, $offsetY, $logoSize, $logoSize)
    $g.Dispose()
    Save-Image $target $destPath
    $target.Dispose()
}

$resDir = Join-Path $root "android\app\src\main\res"

# 1. Launcher Icons (Standard, Round, Foreground)
$iconDensities = @{
    "mdpi"    = @{ Size = 48;  FgSize = 108 }
    "hdpi"    = @{ Size = 72;  FgSize = 162 }
    "xhdpi"   = @{ Size = 96;  FgSize = 216 }
    "xxhdpi"  = @{ Size = 144; FgSize = 324 }
    "xxxhdpi" = @{ Size = 192; FgSize = 432 }
}

foreach ($density in $iconDensities.Keys) {
    $info = $iconDensities[$density]
    $folder = Join-Path $resDir "mipmap-$density"
    Create-LauncherIcon -size $info.Size -destPath (Join-Path $folder "ic_launcher.png")
    Create-RoundLauncherIcon -size $info.Size -destPath (Join-Path $folder "ic_launcher_round.png")
    Create-ForegroundIcon -canvasSize $info.FgSize -destPath (Join-Path $folder "ic_launcher_foreground.png")
}

# 2. Splash Screens
$splashSizes = @(
    @{ Folder = "drawable";             W = 480;  H = 320 }
    @{ Folder = "drawable-land-mdpi";    W = 480;  H = 320 }
    @{ Folder = "drawable-land-hdpi";    W = 800;  H = 480 }
    @{ Folder = "drawable-land-xhdpi";   W = 1280; H = 720 }
    @{ Folder = "drawable-land-xxhdpi";  W = 1600; H = 960 }
    @{ Folder = "drawable-land-xxxhdpi"; W = 1920; H = 1280 }
    @{ Folder = "drawable-port-mdpi";    W = 320;  H = 480 }
    @{ Folder = "drawable-port-hdpi";    W = 480;  H = 800 }
    @{ Folder = "drawable-port-xhdpi";   W = 720;  H = 1280 }
    @{ Folder = "drawable-port-xxhdpi";  W = 960;  H = 1600 }
    @{ Folder = "drawable-port-xxxhdpi"; W = 1280; H = 1920 }
)

foreach ($splash in $splashSizes) {
    $dest = Join-Path $resDir "$($splash.Folder)\splash.png"
    Create-Splash -width $splash.W -height $splash.H -destPath $dest
}

$sourceImg.Dispose()
Write-Host "Android assets generation complete."
