import { createHash } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

export type BackupArchive = {
  format: "hms-backup-v1";
  created_at: string;
  store: unknown;
  documents: { id: string; content_base64: string }[];
};

export function backupDir() {
  return process.env.AIPF_BACKUP_DIR?.trim() || join(process.cwd(), "data", "backups");
}

export function checksumOf(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function writeBackupArchive(archive: BackupArchive, driveFolder = "") {
  const dir = backupDir();
  await mkdir(dir, { recursive: true });
  const stamp = archive.created_at.replace(/[:.]/g, "-");
  const filename = `aipf-backup-${stamp}.json.gz`;
  const bytes = gzipSync(Buffer.from(JSON.stringify(archive)));
  const path = join(dir, filename);
  await writeFile(path, bytes);
  const checksum = checksumOf(bytes);
  let cloud_status = "Skipped";
  let cloud_error = "";
  const drive = driveFolder.trim();
  if (drive) {
    try {
      await mkdir(drive, { recursive: true });
      await copyFile(path, join(drive, filename));
      const copied = await readFile(join(drive, filename));
      cloud_status = checksumOf(copied) === checksum ? "Uploaded" : "Failed";
      if (cloud_status === "Failed") cloud_error = "The Drive copy did not match the local backup.";
    } catch (error) {
      cloud_status = "Failed";
      cloud_error = error instanceof Error ? error.message : "The Drive folder could not be written.";
    }
  }
  return { filename, path, checksum, bytes: bytes.length, cloud_status, cloud_error };
}

export async function readBackupArchive(filename: string) {
  if (!/^aipf-backup-[A-Za-z0-9._-]+\.json\.gz$/.test(filename)) throw new Error("That backup file name is not valid.");
  const path = join(backupDir(), filename);
  const bytes = await readFile(path);
  const archive = JSON.parse(gunzipSync(bytes).toString("utf8")) as BackupArchive;
  if (archive.format !== "hms-backup-v1" || !archive.store) throw new Error("That backup file is not a hospital backup.");
  return { archive, checksum: checksumOf(bytes), bytes: bytes.length, path };
}

export async function pruneBackups(keep: number) {
  const dir = backupDir();
  const files = (await readdir(dir).catch(() => [])).filter((name) => name.startsWith("aipf-backup-") && name.endsWith(".json.gz"));
  const dated = await Promise.all(files.map(async (name) => ({ name, time: (await stat(join(dir, name))).mtimeMs })));
  dated.sort((a, b) => b.time - a.time);
  for (const file of dated.slice(Math.max(1, keep))) await rm(join(dir, file.name), { force: true });
}

let scheduleStarted = false;

export function startBackupSchedule(run: (hhmm: string, day: string) => Promise<void>) {
  if (scheduleStarted) return;
  scheduleStarted = true;
  setInterval(() => {
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    void run(hhmm, day).catch(() => undefined);
  }, 30000).unref?.();
}
