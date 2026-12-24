import {
  BackupError,
  parseAndValidateBackupEnvelope,
  type BackupEnvelope,
} from "./backupEnvelope";
import {
  decryptEncryptedDriveBackup,
  isEncryptedDriveBackup,
  validateEncryptedDriveBackupPackage,
} from "./encryptedDriveBackup";
import { isUnifiedVaultEnvelopeV2 } from "@/core/crypto";

export async function decodeDriveBackupText(
  text: string,
  expectedFileId: string,
  passphrase?: string,
): Promise<{
  envelope: BackupEnvelope;
  remoteChecksum: string;
  mode: "standard_plain" | "encrypted_v1";
}> {
  if (isUnifiedVaultEnvelopeV2(text)) {
    throw new BackupError(
      "UNSUPPORTED_VERSION",
      "Bu Drive yedeği henüz bu sürümde etkin olmayan v2 kasa biçimindedir. Mevcut verileriniz korundu.",
    );
  }
  if (isEncryptedDriveBackup(text)) {
    const pkg = await validateEncryptedDriveBackupPackage(text);
    if (pkg.driveChain && pkg.driveChain.fileId !== expectedFileId) {
      throw new BackupError("CHECKSUM_MISMATCH", "Şifreli Drive yedeğinin dosya kimliği doğrulanamadı.");
    }
    if (!passphrase || passphrase.trim() === "") {
      throw new BackupError(
        "PASSPHRASE_REQUIRED",
        "Bu Google Drive yedeği parola ile şifrelenmiş. Geri yüklemek için yedek parolanızı girin.",
      );
    }
    const envelope = await decryptEncryptedDriveBackup(text, passphrase);
    return { envelope, remoteChecksum: pkg.integritySha256, mode: "encrypted_v1" };
  }
  const envelope = await parseAndValidateBackupEnvelope(text);
  if (envelope.driveChain && envelope.driveChain.fileId !== expectedFileId) {
    throw new BackupError("CHECKSUM_MISMATCH", "Drive yedeğinin dosya kimliği doğrulanamadı.");
  }
  return { envelope, remoteChecksum: envelope.checksumSha256, mode: "standard_plain" };
}
