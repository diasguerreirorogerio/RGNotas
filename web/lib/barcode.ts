/**
 * Reading product barcodes with the device camera, through the browser's own BarcodeDetector
 * (Chrome and Edge on Android, ChromeOS and Windows; Safari on iPhone does not have it yet). No
 * library and nothing leaves the device: the frames are read in the page and only the code is used.
 */

/** The formats on product packaging: EAN/GTIN and UPC, plus Code 128 for shop-made labels. */
export const BARCODE_FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"] as const;
export type BarcodeFormat = (typeof BARCODE_FORMATS)[number];

export interface DetectedBarcode { rawValue: string; format: string }
export interface BarcodeDetectorLike { detect(source: CanvasImageSource): Promise<DetectedBarcode[]> }
interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

function detectorClass(): BarcodeDetectorConstructor | null {
  if (typeof window === "undefined") return null;
  const value = (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
  return typeof value === "function" ? value : null;
}

/** The browser can read barcodes and has a camera API: the scan button only shows when true. */
export function barcodeSupported(): boolean {
  return detectorClass() !== null && typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function";
}

/** A detector for the formats this browser knows among the product ones; null when it knows none. */
export async function createBarcodeDetector(): Promise<BarcodeDetectorLike | null> {
  const Detector = detectorClass();
  if (!Detector) return null;
  let formats: string[] = [...BARCODE_FORMATS];
  try {
    const supported = await Detector.getSupportedFormats?.();
    if (supported) formats = formats.filter((format) => supported.includes(format));
  } catch { /* older implementations: ask for all and let the browser ignore the rest */ }
  if (formats.length === 0) return null;
  return new Detector({ formats });
}

/** GTIN-8, 12, 13 or 14 with the right check digit (mod 10, weights 3 and 1 from the right). */
export function validGtin(value: string): boolean {
  if (!/^(?:\d{8}|\d{12,14})$/.test(value)) return false;
  const digits = value.split("").map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/**
 * The code to use from a camera read, or null to ignore it: a numeric product code must pass its
 * check digit (a half-read frame often gives a wrong number); a Code 128 label is taken as printed.
 */
export function acceptedCode(detected: DetectedBarcode): string | null {
  const value = detected.rawValue.trim();
  if (!value) return null;
  if (detected.format === "code_128") return value.length <= 60 ? value : null;
  return validGtin(value) ? value : null;
}

/** The same GTIN written with or without leading zeros (UPC-A 12 digits is EAN-13 with a 0 in front). */
export function sameGtin(a: string, b: string): boolean {
  return a.replace(/^0+/, "") === b.replace(/^0+/, "");
}
