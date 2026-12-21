// داتا بيز جديدة قبل كل تشغيل
import { execFileSync } from 'node:child_process';
export default function globalSetup() {
  execFileSync(process.execPath, ['tests/e2e/seed.mjs', 'tests/e2e/.e2e.db'], { stdio: 'inherit' });
}
