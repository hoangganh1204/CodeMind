const ADDRESS_SHOW_PREFIX = 6; // chars to show at start: "0xaaaa"
const ADDRESS_SHOW_SUFFIX = 4; // chars to show at end: "aaaa"
const ADDRESS_MIN_LENGTH = ADDRESS_SHOW_PREFIX + ADDRESS_SHOW_SUFFIX + 3; // prefix + "..." + suffix

const KB = 1024;
const MB = 1024 * KB;
const GB = 1024 * MB;

/**
 * Truncates a Sui wallet address for display.
 * "0x" + 64 hex chars → "0xabcd...ef12"
 */
export function truncateAddress(addr: string): string {
  if (addr.length <= ADDRESS_MIN_LENGTH) return addr;
  return `${addr.slice(0, ADDRESS_SHOW_PREFIX)}...${addr.slice(-ADDRESS_SHOW_SUFFIX)}`;
}

/**
 * Converts a byte count to a human-readable string.
 * Examples: 512 → "512 B", 1536 → "1.5 KB", 2097152 → "2.0 MB"
 */
export function humanReadableBytes(bytes: number): string {
  if (bytes < KB) return `${bytes} B`;
  if (bytes < MB) return `${(bytes / KB).toFixed(1)} KB`;
  if (bytes < GB) return `${(bytes / MB).toFixed(1)} MB`;
  return `${(bytes / GB).toFixed(1)} GB`;
}
