const NUL = "\0";
const BACKSLASH = "\\";
const HOME_MARKER = "~";
const WINDOWS_DRIVE_PATTERN = /^[A-Za-z]:[\\/]/;
const ABSOLUTE_PREFIX = "/";

/**
 * True when a cited artifact path is non-empty, relative to the evidence folder in form (not absolute,
 * not a Windows drive path, not `~` or `~/...`) and free of NUL and backslash. A name that merely starts
 * with `~` is fine. Containment in the evidence folder is checked separately against real paths.
 */
export function isRelativeEvidencePath(cited: string): boolean {
  if (cited.length === 0) return false;
  if (cited.startsWith(ABSOLUTE_PREFIX) || WINDOWS_DRIVE_PATTERN.test(cited)) return false;
  if (cited === HOME_MARKER || cited.startsWith(`${HOME_MARKER}/`)) return false;
  return !cited.includes(NUL) && !cited.includes(BACKSLASH);
}
