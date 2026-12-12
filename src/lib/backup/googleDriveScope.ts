/**
 * Google Drive OAuth en az yetki (least-privilege) kapsam dogrulamasi.
 * Yalnizca gizli uygulama klasoru (drive.appdata) kabul edilir;
 * drive, drive.file, drive.readonly vb. genis Drive yetkileri reddedilir.
 */

export const DRIVE_APPDATA_SCOPE = "https://www.googleapis.com/auth/drive.appdata" as const;

const DRIVE_SCOPE_PATTERN = /^(?:https:\/\/www\.googleapis\.com\/auth\/)?drive(?:\.|$)/i;

export function isStrictDriveAppDataScope(
  rawScope: string | null | undefined,
  options: { requirePresent?: boolean } = {},
): boolean {
  if (typeof rawScope !== "string" || rawScope.trim() === "") {
    return options.requirePresent ? false : true;
  }
  const granted = rawScope.trim().split(/\s+/).filter(Boolean);
  if (granted.length === 0) {
    return options.requirePresent ? false : true;
  }
  const hasAppData = granted.includes(DRIVE_APPDATA_SCOPE);
  const hasOverbroadDrive = granted.some(
    (scope) => DRIVE_SCOPE_PATTERN.test(scope) && scope !== DRIVE_APPDATA_SCOPE,
  );
  return hasAppData && !hasOverbroadDrive;
}
