const SHA256_FINGERPRINT_PATTERN = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/i;
const PACKAGE_NAME_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;

export interface DigitalAssetLinkStatement {
  relation: string[];
  target: {
    namespace: "android_app";
    package_name: string;
    sha256_cert_fingerprints: string[];
  };
}

/**
 * Ortam degiskenlerinden gecerli Android Digital Asset Links dizisi uretir.
 * Tanimli degilse sahte parmak izi uretmeden bos dizi ([]) doner.
 */
export function buildAssetLinksPayload(
  rawPackageName: string | undefined,
  rawFingerprints: string | undefined,
): DigitalAssetLinkStatement[] {
  const packageName = (rawPackageName ?? "").trim();
  if (!packageName || !PACKAGE_NAME_PATTERN.test(packageName)) {
    return [];
  }

  const fingerprints = (rawFingerprints ?? "")
    .split(",")
    .map((item) => item.trim().toUpperCase())
    .filter((item) => SHA256_FINGERPRINT_PATTERN.test(item));

  const uniqueFingerprints = Array.from(new Set(fingerprints));
  if (uniqueFingerprints.length === 0) {
    return [];
  }

  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: packageName,
        sha256_cert_fingerprints: uniqueFingerprints,
      },
    },
  ];
}
