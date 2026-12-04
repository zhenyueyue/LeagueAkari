export function isAugmentOcrSupportedPlatform(
  platform: NodeJS.Platform = process.platform
): boolean {
  return platform === 'win32'
}
