import fs from 'node:fs';
import path from 'node:path';

export interface SystemReleaseInfo {
  release: string;
  createdAt: string | null;
}

const releaseState = globalThis as typeof globalThis & {
  faiSystemReleaseInfo?: SystemReleaseInfo;
};

/**
 * 讀取離線更新檔寫入的 FAI-Release.json 版本資訊；開發環境未含該檔時回退至 package.json 版本。
 */
export function getSystemReleaseInfo(): SystemReleaseInfo {
  if (releaseState.faiSystemReleaseInfo) return releaseState.faiSystemReleaseInfo;

  let release = '開發環境 (v2.0.1)';
  let createdAt: string | null = null;

  try {
    const pkgPath = path.join(process.cwd(), 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
    if (pkg.version) release = `開發環境 (v${pkg.version})`;
  } catch {
    // Keep default label if package.json cannot be read.
  }

  try {
    const releasePath = path.join(process.cwd(), 'FAI-Release.json');
    if (fs.existsSync(releasePath)) {
      const data = JSON.parse(fs.readFileSync(releasePath, 'utf8')) as { release?: string; createdAt?: string };
      if (typeof data.release === 'string' && data.release.trim()) {
        release = data.release.trim();
        createdAt = typeof data.createdAt === 'string' ? data.createdAt : null;
      }
    }
  } catch {
    // Keep package fallback if FAI-Release.json is malformed.
  }

  const info = { release, createdAt };
  releaseState.faiSystemReleaseInfo = info;
  return info;
}
