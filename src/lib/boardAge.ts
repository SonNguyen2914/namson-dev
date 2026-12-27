/** WHEN THE BOARD ON SCREEN IS FROM: the older of the moment this page read
 *  it and the moment it was built. The edge may answer with a copy up to
 *  eleven minutes old, and counting from the read made that copy look new
 *  straight after a press of refresh. A build time that is missing, or ahead
 *  of the reader's clock, leaves the read. */
export function boardFrom(readAt: number, generatedAt: string | null | undefined): number {
  const built = Date.parse(generatedAt ?? "");
  return Number.isFinite(built) ? Math.min(readAt, built) : readAt;
}
