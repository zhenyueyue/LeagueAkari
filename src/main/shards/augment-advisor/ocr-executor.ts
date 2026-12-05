import type { AugmentScreenBand, OcrPositionedLine } from '@shared/data-adapter/augment-advisor'
import { desktopCapturer, screen } from 'electron'
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

import type { AkariLogger } from '../logger-factory'
import { computeAugmentCaptureBand } from './layout'
import { isAugmentOcrSupportedPlatform } from './platform'

export {
  DEFAULT_AUGMENT_CAPTURE_BAND,
  computeAugmentCaptureBand,
  type NormalizedRoi,
  type PixelRoi
} from './layout'

export interface AugmentOcrScanResult {
  ok: boolean
  foundWindow: boolean
  /** True when the title strip pixels have not meaningfully changed since the previous scan. */
  unchanged: boolean
  /** Whether the League game window was in front during the scan; undefined when unknown. */
  gameForeground?: boolean
  lines: OcrPositionedLine[]
  bandRect: AugmentScreenBand | null
  /** Normalized cursor X within the capture band (0..1) at scan time. */
  cursorBandX: number | null
  /** Normalized cursor Y within the primary screen height (0..1) at scan time. */
  cursorScreenY: number | null
  durationMs: number
  error?: string
}

export interface ScanAugmentCardsOptions {
  languageTag?: string
  /** Bypass frame-diff skip (used for manual hotkeys or initial scans). */
  forceOcr?: boolean
  /**
   * Run OCR even when the frame did not change since the last OCR pass, but still honour the
   * game-foreground gate (unlike forceOcr). Used to retry after a miss on a static offer screen.
   */
  ignoreFrameDiff?: boolean
}

const OCR_SCAN_TIMEOUT_MS = 8_000

/**
 * Persistent PowerShell worker with sub-millisecond C# LockBits frame-diff fingerprinting:
 * - Captures ONLY the tiny 11%-height title strip via GDI CopyFromScreen (~4ms, zero WGC churn).
 * - Compares a 32x8 luminance signature against the previous frame; if unchanged (< 3.0 MAD),
 *   returns `{ unchanged: true }` immediately without encoding PNG or invoking WinRT OCR.
 * - When the player rerolls or opens/closes augment cards, pixels change immediately and WinRT OCR
 *   runs in ~150ms for near-instant overlay updates.
 */
const POWERSHELL_OCR_WORKER_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]

Add-Type -ReferencedAssemblies System.Drawing @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class AkariFastFrameHelper {
  [DllImport("user32.dll")]
  public static extern bool SetProcessDPIAware();

  [DllImport("user32.dll")]
  private static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  private static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder lpClassName, int nMaxCount);

  [DllImport("user32.dll")]
  private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

  // True only when the League of Legends *game* window (not the desktop, a browser or the UX
  // client) is the current foreground window. After a remake the HWND/class can differ slightly
  // from the previous process, so accept Riot* classes, a League title, or the game process name.
  public static bool IsLeagueGameForeground() {
    IntPtr hwnd = GetForegroundWindow();
    if (hwnd == IntPtr.Zero) return false;

    System.Text.StringBuilder className = new System.Text.StringBuilder(256);
    if (GetClassName(hwnd, className, className.Capacity) > 0) {
      string cn = className.ToString();
      if (cn == "RiotWindowClass" || cn.StartsWith("Riot", StringComparison.OrdinalIgnoreCase)) {
        return true;
      }
    }

    System.Text.StringBuilder title = new System.Text.StringBuilder(512);
    if (GetWindowText(hwnd, title, title.Capacity) > 0) {
      string t = title.ToString();
      // Game window title; exclude the UX client ("League of Legends (TM) Client" still matches —
      // rely on process name below to reject LeagueClientUx when class/title are ambiguous).
      if (t.IndexOf("League of Legends", StringComparison.OrdinalIgnoreCase) >= 0) {
        uint titlePid;
        GetWindowThreadProcessId(hwnd, out titlePid);
        if (titlePid != 0) {
          try {
            using (System.Diagnostics.Process tp = System.Diagnostics.Process.GetProcessById((int)titlePid)) {
              string pn = tp.ProcessName;
              if (pn.StartsWith("LeagueClient", StringComparison.OrdinalIgnoreCase)) return false;
              if (string.Equals(pn, "League of Legends", StringComparison.OrdinalIgnoreCase)) return true;
            }
          } catch { }
        }
      }
    }

    uint pid;
    GetWindowThreadProcessId(hwnd, out pid);
    if (pid == 0) return false;
    try {
      using (System.Diagnostics.Process process = System.Diagnostics.Process.GetProcessById((int)pid)) {
        return string.Equals(process.ProcessName, "League of Legends", StringComparison.OrdinalIgnoreCase);
      }
    } catch {
      return false;
    }
  }

  public static byte[] ComputeSignature(Bitmap bmp) {
    const int cols = 32;
    const int rows = 8;
    byte[] sig = new byte[cols * rows];
    int w = bmp.Width;
    int h = bmp.Height;
    if (w <= 0 || h <= 0) return sig;

    BitmapData data = bmp.LockBits(
      new Rectangle(0, 0, w, h),
      ImageLockMode.ReadOnly,
      PixelFormat.Format24bppRgb
    );
    try {
      int stride = Math.Abs(data.Stride);
      byte[] rowBuf = new byte[stride];
      for (int r = 0; r < rows; r++) {
        int y = Math.Min(h - 1, (int)((r + 0.5) * h / rows));
        IntPtr rowPtr = IntPtr.Add(data.Scan0, y * data.Stride);
        Marshal.Copy(rowPtr, rowBuf, 0, stride);
        for (int c = 0; c < cols; c++) {
          int x = Math.Min(w - 1, (int)((c + 0.5) * w / cols));
          int offset = x * 3;
          int b = rowBuf[offset];
          int g = rowBuf[offset + 1];
          int red = rowBuf[offset + 2];
          sig[r * cols + c] = (byte)((red * 77 + g * 150 + b * 29) >> 8);
        }
      }
    } finally {
      bmp.UnlockBits(data);
    }
    return sig;
  }

  public static double MeanAbsDiff(byte[] a, byte[] b) {
    if (a == null || b == null || a.Length != b.Length || a.Length == 0) return 255.0;
    long sum = 0;
    for (int i = 0; i < a.Length; i++) {
      int d = a[i] - b[i];
      sum += d < 0 ? -d : d;
    }
    return (double)sum / a.Length;
  }
}
"@

try { [void][AkariFastFrameHelper]::SetProcessDPIAware() } catch {}

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*'
})[0]

function Await-WinRt($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}

function Get-OcrEngine([string]$PreferredTag) {
  if ($PreferredTag) {
    try {
      $lang = [Windows.Globalization.Language]::new($PreferredTag)
      $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
      if ($null -ne $engine) { return $engine }
    } catch {}
  }
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if ($null -ne $engine) { return $engine }
  $available = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages
  if ($available.Count -gt 0) {
    return [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($available[0])
  }
  return $null
}

function Recognize-PngBytes([byte[]]$Bytes, $Engine) {
  $stream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
  try {
    $writer = New-Object Windows.Storage.Streams.DataWriter($stream.GetOutputStreamAt(0))
    $writer.WriteBytes($Bytes)
    $null = Await-WinRt ($writer.StoreAsync()) ([UInt32])
    $null = Await-WinRt ($writer.FlushAsync()) ([Boolean])
    $writer.DetachStream() | Out-Null
    $writer.Dispose()

    $decoder = Await-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bmpW = [double][Math]::Max(1, $decoder.PixelWidth)
    $bmpH = [double][Math]::Max(1, $decoder.PixelHeight)
    $softwareBitmap = Await-WinRt ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    try {
      $ocrResult = Await-WinRt ($Engine.RecognizeAsync($softwareBitmap)) ([Windows.Media.Ocr.OcrResult])
      $resultLines = @()
      foreach ($line in $ocrResult.Lines) {
        if ($line.Words.Count -eq 0) { continue }
        # Windows OCR joins words on the same baseline into ONE line, so neighbouring card titles
        # (and short names such as 大力) can come back merged as a single line whose center falls
        # between two cards. Split a line wherever the horizontal gap between two words is far wider
        # than any gap inside a title, so each card title keeps its own position and text.
        $segWords = @()
        $prevRight = $null
        $segments = @()
        foreach ($word in $line.Words) {
          $r = $word.BoundingRect
          if ($null -ne $prevRight -and (($r.X - $prevRight) / $bmpW) -gt 0.05) {
            $segments += ,$segWords
            $segWords = @()
          }
          $segWords += $word
          $prevRight = $r.X + $r.Width
        }
        if ($segWords.Count -gt 0) { $segments += ,$segWords }

        foreach ($seg in $segments) {
          $minX = [double]::PositiveInfinity
          $minY = [double]::PositiveInfinity
          $maxX = [double]::NegativeInfinity
          $maxY = [double]::NegativeInfinity
          $texts = @()
          foreach ($word in $seg) {
            $r = $word.BoundingRect
            if ($r.X -lt $minX) { $minX = $r.X }
            if ($r.Y -lt $minY) { $minY = $r.Y }
            if (($r.X + $r.Width) -gt $maxX) { $maxX = $r.X + $r.Width }
            if (($r.Y + $r.Height) -gt $maxY) { $maxY = $r.Y + $r.Height }
            $texts += $word.Text
          }
          $cx = (($minX + $maxX) / 2.0) / $bmpW
          $cy = (($minY + $maxY) / 2.0) / $bmpH
          $resultLines += @{
            text = ($texts -join ' ')
            centerX = [Math]::Round($cx, 4)
            centerY = [Math]::Round($cy, 4)
          }
        }
      }
      return ,$resultLines
    } finally {
      $softwareBitmap.Dispose()
    }
  } finally {
    $stream.Dispose()
  }
}

$cachedEngine = $null
$cachedTag = ''
$lastSignature = $null

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if ([string]::IsNullOrWhiteSpace($line)) { continue }

  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  try {
    $req = $line | ConvertFrom-Json
    if ($req.action -eq 'ping') {
      $engine = Get-OcrEngine $req.languageTag
      $resp = @{ ok = ($null -ne $engine); unchanged = $false; lines = @(); durationMs = [int]$sw.ElapsedMilliseconds }
      [Console]::Out.WriteLine(($resp | ConvertTo-Json -Compress -Depth 4))
      [Console]::Out.Flush()
      continue
    }

    if ($req.action -eq 'foreground') {
      $resp = @{ ok = $true; unchanged = $false; lines = @(); foreground = [AkariFastFrameHelper]::IsLeagueGameForeground(); durationMs = [int]$sw.ElapsedMilliseconds }
      [Console]::Out.WriteLine(($resp | ConvertTo-Json -Compress -Depth 4))
      [Console]::Out.Flush()
      continue
    }

    if ($req.action -eq 'reset') {
      $lastSignature = $null
      $resp = @{ ok = $true; unchanged = $false; lines = @(); durationMs = [int]$sw.ElapsedMilliseconds }
      [Console]::Out.WriteLine(($resp | ConvertTo-Json -Compress -Depth 4))
      [Console]::Out.Flush()
      continue
    }

    $tag = [string]$req.languageTag
    if ($null -eq $cachedEngine -or $cachedTag -ne $tag) {
      $cachedEngine = Get-OcrEngine $tag
      $cachedTag = $tag
    }
    if ($null -eq $cachedEngine) {
      $resp = @{ ok = $false; unchanged = $false; lines = @(); durationMs = [int]$sw.ElapsedMilliseconds; error = 'No Windows OCR language engine available' }
      [Console]::Out.WriteLine(($resp | ConvertTo-Json -Compress -Depth 4))
      [Console]::Out.Flush()
      continue
    }

    if ($req.action -eq 'capture-and-recognize') {
      $rx = [int]$req.rect.x
      $ry = [int]$req.rect.y
      $rw = [Math]::Max(1, [int]$req.rect.width)
      $rh = [Math]::Max(1, [int]$req.rect.height)
      $forceOcr = [bool]$req.forceOcr
      $ignoreFrameDiff = [bool]$req.ignoreFrameDiff
      $gameForeground = [AkariFastFrameHelper]::IsLeagueGameForeground()

      # Only look at the screen while the game itself is in front. Otherwise the desktop or a
      # browser would be captured and could produce stale or false augment offers.
      if (-not $forceOcr -and -not $gameForeground) {
        $resp = @{ ok = $true; unchanged = $false; lines = @(); foreground = $false; durationMs = [int]$sw.ElapsedMilliseconds }
        [Console]::Out.WriteLine(($resp | ConvertTo-Json -Compress -Depth 4))
        [Console]::Out.Flush()
        continue
      }

      $bmp = New-Object System.Drawing.Bitmap($rw, $rh, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
      $g = [System.Drawing.Graphics]::FromImage($bmp)
      try {
        $g.CopyFromScreen($rx, $ry, 0, 0, $bmp.Size, [System.Drawing.CopyPixelOperation]::SourceCopy)
        $sig = [AkariFastFrameHelper]::ComputeSignature($bmp)
        $diff = [AkariFastFrameHelper]::MeanAbsDiff($lastSignature, $sig)
        if (-not $forceOcr -and -not $ignoreFrameDiff -and $null -ne $lastSignature -and $diff -lt 3.0) {
          $resp = @{
            ok = $true
            unchanged = $true
            lines = @()
            foreground = $gameForeground
            durationMs = [int]$sw.ElapsedMilliseconds
          }
          [Console]::Out.WriteLine(($resp | ConvertTo-Json -Compress -Depth 4))
          [Console]::Out.Flush()
          continue
        }
        $lastSignature = $sig

        $ms = New-Object System.IO.MemoryStream
        try {
          $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
          $pngBytes = $ms.ToArray()
        } finally {
          $ms.Dispose()
        }
      } finally {
        $g.Dispose()
        $bmp.Dispose()
      }

      $lines = Recognize-PngBytes $pngBytes $cachedEngine
      $resp = @{
        ok = $true
        unchanged = $false
        lines = $lines
        foreground = $gameForeground
        durationMs = [int]$sw.ElapsedMilliseconds
      }
      [Console]::Out.WriteLine(($resp | ConvertTo-Json -Compress -Depth 4))
      [Console]::Out.Flush()
      continue
    }

    $pngBytes = [Convert]::FromBase64String([string]$req.pngBase64)
    $lines = Recognize-PngBytes $pngBytes $cachedEngine

    $resp = @{
      ok = $true
      unchanged = $false
      lines = $lines
      durationMs = [int]$sw.ElapsedMilliseconds
    }
    [Console]::Out.WriteLine(($resp | ConvertTo-Json -Compress -Depth 4))
    [Console]::Out.Flush()
  } catch {
    $resp = @{
      ok = $false
      unchanged = $false
      lines = @()
      durationMs = [int]$sw.ElapsedMilliseconds
      error = $_.Exception.Message
    }
    [Console]::Out.WriteLine(($resp | ConvertTo-Json -Compress -Depth 4))
    [Console]::Out.Flush()
  }
}
`

interface WorkerResponse {
  ok: boolean
  unchanged: boolean
  lines: OcrPositionedLine[]
  /** Whether the League game window was the foreground window, when the worker checked it. */
  foreground?: boolean
  durationMs: number
  error?: string
}

interface PendingRequest {
  resolve: (result: WorkerResponse) => void
  timer: ReturnType<typeof setTimeout>
}

export class AugmentOcrExecutor {
  private _worker: ChildProcessWithoutNullStreams | null = null
  private _pending: PendingRequest | null = null
  private _busy = false
  private _gdiBlocked = false
  /** Temp dir holding the worker .ps1 (EncodedCommand exceeds Windows' ~32767 argv limit). */
  private _workerScriptDir: string | null = null
  private _workerScriptPath: string | null = null
  private _lastWorkerError: string | null = null

  constructor(private readonly _logger: AkariLogger) {}

  isSupported(): boolean {
    return isAugmentOcrSupportedPlatform()
  }

  async checkAvailability(languageTag?: string): Promise<boolean> {
    if (!this.isSupported()) return false
    const result = await this._sendCommand({ action: 'ping', languageTag: languageTag ?? '' })
    if (!result.ok) {
      const detail = result.error || this._lastWorkerError || 'unknown error'
      this._logger.warn(`Augment advisor Windows OCR availability check failed: ${detail}`)
      return false
    }
    return true
  }

  /**
   * Asks the worker whether the League game window is the foreground window.
   * Returns null when it cannot tell right now (unsupported platform or a scan is in flight).
   */
  async isGameForeground(): Promise<boolean | null> {
    if (!this.isSupported()) return null
    // A scan in flight owns the worker pipe; caller should retry. Do not lie with `false`.
    if (this._busy) return null
    const result = await this._sendCommand({ action: 'foreground' })
    if (!result.ok) {
      this._logger.warn(
        `Augment OCR foreground probe failed: ${result.error ?? this._lastWorkerError ?? 'unknown'}`
      )
      return null
    }
    return typeof result.foreground === 'boolean' ? result.foreground : null
  }

  resetFrameCache() {
    if (!this._worker || this._busy) return
    void this._sendCommand({ action: 'reset' })
  }

  async scanAugmentCards(options: ScanAugmentCardsOptions = {}): Promise<AugmentOcrScanResult> {
    const { languageTag, forceOcr = false, ignoreFrameDiff = false } = options
    if (!this.isSupported()) {
      return {
        ok: false,
        foundWindow: false,
        unchanged: false,
        lines: [],
        bandRect: null,
        cursorBandX: null,
        cursorScreenY: null,
        durationMs: 0,
        error: 'OCR is only supported on Windows'
      }
    }

    if (this._busy) {
      return {
        ok: false,
        foundWindow: false,
        unchanged: false,
        lines: [],
        bandRect: null,
        cursorBandX: null,
        cursorScreenY: null,
        durationMs: 0,
        error: 'OCR scan already in progress'
      }
    }

    const startedAt = Date.now()
    try {
      const display = screen.getPrimaryDisplay()
      const scale = display.scaleFactor || 1
      const physWidth = Math.max(1, Math.round(display.bounds.width * scale))
      const physHeight = Math.max(1, Math.round(display.bounds.height * scale))
      const physBand = computeAugmentCaptureBand(physWidth, physHeight)

      if (!physBand) {
        return {
          ok: true,
          foundWindow: false,
          unchanged: false,
          lines: [],
          bandRect: null,
          cursorBandX: null,
          cursorScreenY: null,
          durationMs: Date.now() - startedAt
        }
      }

      const bandRect: AugmentScreenBand = {
        x: Math.round(display.bounds.x * scale) + physBand.x,
        y: Math.round(display.bounds.y * scale) + physBand.y,
        width: physBand.width,
        height: physBand.height
      }

      // Read-only cursor query (no OS mouse hook) for automatic picked-augment inference.
      const dipBand = computeAugmentCaptureBand(display.bounds.width, display.bounds.height)
      const cursor = screen.getCursorScreenPoint()
      const cursorBandX = dipBand
        ? Number(((cursor.x - (display.bounds.x + dipBand.x)) / dipBand.width).toFixed(4))
        : null
      const cursorScreenY = Number(
        ((cursor.y - display.bounds.y) / Math.max(1, display.bounds.height)).toFixed(4)
      )

      // 1. Prefer lightweight GDI strip capture with C# LockBits frame-diff skip (~4ms idle).
      if (!this._gdiBlocked) {
        const gdiOcr = await this._sendCommand({
          action: 'capture-and-recognize',
          languageTag: languageTag ?? '',
          rect: bandRect,
          forceOcr,
          ignoreFrameDiff
        })

        if (gdiOcr.ok) {
          if (gdiOcr.foreground === false && !forceOcr) {
            return {
              ok: true,
              foundWindow: false,
              unchanged: false,
              gameForeground: false,
              lines: [],
              bandRect: null,
              cursorBandX,
              cursorScreenY,
              durationMs: Date.now() - startedAt
            }
          }

          return {
            ok: true,
            foundWindow: true,
            unchanged: gdiOcr.unchanged,
            gameForeground: gdiOcr.foreground,
            lines: gdiOcr.lines,
            bandRect,
            cursorBandX,
            cursorScreenY,
            durationMs: Date.now() - startedAt
          }
        }

        if (gdiOcr.error && /CopyFromScreen|handle is invalid/i.test(gdiOcr.error)) {
          this._gdiBlocked = true
          this._logger.warn(
            `Lightweight GDI capture unavailable (${gdiOcr.error}); falling back to desktopCapturer`
          )
        } else {
          return {
            ok: false,
            foundWindow: true,
            unchanged: false,
            lines: [],
            bandRect,
            cursorBandX,
            cursorScreenY,
            durationMs: Date.now() - startedAt,
            error: gdiOcr.error
          }
        }
      }

      // 2. Fallback to Electron desktopCapturer (capped to 1600px wide).
      const capWidth = Math.min(1600, physWidth)
      const capHeight = Math.max(1, Math.round((capWidth * physHeight) / physWidth))
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: capWidth, height: capHeight }
      })

      const targetSource =
        sources.find((source) => source.display_id === String(display.id)) ?? sources[0]

      if (!targetSource || targetSource.thumbnail.isEmpty()) {
        return {
          ok: true,
          foundWindow: false,
          unchanged: false,
          lines: [],
          bandRect: null,
          cursorBandX,
          cursorScreenY,
          durationMs: Date.now() - startedAt
        }
      }

      const imageSize = targetSource.thumbnail.getSize()
      const cropRect = computeAugmentCaptureBand(imageSize.width, imageSize.height)
      if (!cropRect) {
        return {
          ok: true,
          foundWindow: false,
          unchanged: false,
          lines: [],
          bandRect: null,
          cursorBandX,
          cursorScreenY,
          durationMs: Date.now() - startedAt
        }
      }

      const pngBase64 = targetSource.thumbnail.crop(cropRect).toPNG().toString('base64')
      const ocr = await this._sendCommand({
        action: 'recognize',
        languageTag: languageTag ?? '',
        pngBase64
      })

      return {
        ok: ocr.ok,
        foundWindow: true,
        unchanged: false,
        lines: ocr.lines,
        bandRect,
        cursorBandX,
        cursorScreenY,
        durationMs: Date.now() - startedAt,
        error: ocr.error
      }
    } catch (error) {
      return {
        ok: false,
        foundWindow: false,
        unchanged: false,
        lines: [],
        bandRect: null,
        cursorBandX: null,
        cursorScreenY: null,
        durationMs: Date.now() - startedAt,
        error: error instanceof Error ? error.message : String(error)
      }
    }
  }

  dispose() {
    this._rejectPending('OCR worker disposed')
    if (this._worker) {
      try {
        this._worker.kill()
      } catch {
        // Ignore process already exited errors.
      }
      this._worker = null
    }
    this._busy = false
    this._cleanupWorkerScript()
  }

  private _cleanupWorkerScript() {
    if (this._workerScriptDir) {
      try {
        rmSync(this._workerScriptDir, { recursive: true, force: true })
      } catch {
        // ignore
      }
    }
    this._workerScriptDir = null
    this._workerScriptPath = null
  }

  private _ensureWorkerScriptPath(): string {
    if (this._workerScriptPath) return this._workerScriptPath
    const dir = mkdtempSync(join(tmpdir(), 'akari-ocr-'))
    const scriptPath = join(dir, 'worker.ps1')
    writeFileSync(scriptPath, POWERSHELL_OCR_WORKER_SCRIPT, 'utf8')
    this._workerScriptDir = dir
    this._workerScriptPath = scriptPath
    return scriptPath
  }

  private _ensureWorker(): ChildProcessWithoutNullStreams {
    if (this._worker && !this._worker.killed && this._worker.exitCode === null) {
      return this._worker
    }

    // Launch via -File: the script's UTF-16LE EncodedCommand is ~33k chars and exceeds
    // Windows' CreateProcess command-line limit (~32767), so the worker never started.
    const scriptPath = this._ensureWorkerScriptPath()
    this._lastWorkerError = null
    const child = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath
      ],
      {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      }
    )

    const rl = createInterface({ input: child.stdout })
    rl.on('line', (line) => {
      if (!this._pending) return
      const pending = this._pending
      this._pending = null
      clearTimeout(pending.timer)
      this._busy = false

      try {
        const parsed = JSON.parse(line) as {
          ok?: boolean
          unchanged?: boolean
          foreground?: boolean
          lines?: unknown
          durationMs?: number
          error?: string
        }
        const rawLines = Array.isArray(parsed.lines) ? parsed.lines : []
        const lines: OcrPositionedLine[] = rawLines.flatMap((item) => {
          if (typeof item !== 'object' || item === null) return []
          const entry = item as Record<string, unknown>
          const text = typeof entry.text === 'string' ? entry.text : ''
          const centerX = typeof entry.centerX === 'number' ? entry.centerX : 0.5
          const centerY = typeof entry.centerY === 'number' ? entry.centerY : 0.5
          return text.trim() ? [{ text, centerX, centerY }] : []
        })

        pending.resolve({
          ok: Boolean(parsed.ok),
          unchanged: Boolean(parsed.unchanged),
          lines,
          foreground: typeof parsed.foreground === 'boolean' ? parsed.foreground : undefined,
          durationMs: typeof parsed.durationMs === 'number' ? parsed.durationMs : 0,
          error: typeof parsed.error === 'string' ? parsed.error : undefined
        })
      } catch (error) {
        pending.resolve({
          ok: false,
          unchanged: false,
          lines: [],
          durationMs: 0,
          error: `Invalid OCR worker response: ${String(error)}`
        })
      }
    })

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8').trim()
      if (text) {
        this._lastWorkerError = text
        this._logger.warn(`Augment OCR worker stderr: ${text}`)
      }
    })

    child.on('exit', (code) => {
      const reason = `OCR worker exited with code ${code ?? 'unknown'}`
      this._lastWorkerError = reason
      if (this._worker === child) {
        this._worker = null
      }
      this._rejectPending(reason)
    })

    child.on('error', (error) => {
      this._lastWorkerError = error.message
      this._logger.warn(`Augment OCR worker process error: ${error.message}`)
      if (this._worker === child) {
        this._worker = null
      }
      this._rejectPending(error.message)
    })

    this._worker = child
    return child
  }

  private _sendCommand(payload: Record<string, unknown>): Promise<WorkerResponse> {
    this._busy = true
    return new Promise((resolve) => {
      try {
        const worker = this._ensureWorker()
        const timer = setTimeout(() => {
          this._logger.warn('Augment OCR worker timed out; restarting worker')
          this.dispose()
          resolve({
            ok: false,
            unchanged: false,
            lines: [],
            durationMs: OCR_SCAN_TIMEOUT_MS,
            error: 'OCR scan timed out'
          })
        }, OCR_SCAN_TIMEOUT_MS)

        this._pending = { resolve, timer }
        worker.stdin.write(`${JSON.stringify(payload)}\n`, 'utf8')
      } catch (error) {
        this._busy = false
        resolve({
          ok: false,
          unchanged: false,
          lines: [],
          durationMs: 0,
          error: error instanceof Error ? error.message : String(error)
        })
      }
    })
  }

  private _rejectPending(reason: string) {
    if (!this._pending) return
    const pending = this._pending
    this._pending = null
    clearTimeout(pending.timer)
    this._busy = false
    pending.resolve({
      ok: false,
      unchanged: false,
      lines: [],
      durationMs: 0,
      error: reason
    })
  }
}
