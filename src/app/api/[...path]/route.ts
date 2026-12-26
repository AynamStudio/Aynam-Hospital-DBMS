import { startBackupSchedule } from "@/lib/backup";
import { handleHospital, runScheduledBackup } from "@/lib/hospital";

startBackupSchedule(runScheduledBackup);

async function run(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return handleHospital(request, path || []);
}

export const GET = run;
export const POST = run;
export const PUT = run;
export const PATCH = run;
export const DELETE = run;
export const HEAD = run;
