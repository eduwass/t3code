// oxlint-disable effecttsgo/node-builtin-import -- Fork-only: reads the Mac's stage directory and leaves a waiter running after the app quits.
// T3 Space has no update feed. fork/mac.sh stages a new build on the Mac and
// fork/mac-install.sh swaps it in when the app quits. This lets the sidebar's
// update pill show the staged build and restart into it.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { app } from "electron";

const STAGE_DIR = NodePath.join(NodeOS.homedir(), "Library", "Caches", "t3space-fork");

const plistString = (plist: string, key: string): string | null =>
  new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plist)?.[1] ?? null;

/** The commit the build stamped into its package.json; Electron's fs reads inside app.asar. */
const stampedCommit = (packageJsonPath: string): string | null => {
  try {
    const parsed: unknown = JSON.parse(NodeFS.readFileSync(packageJsonPath, "utf8"));
    return typeof parsed === "object" &&
      parsed !== null &&
      "t3codeCommitHash" in parsed &&
      typeof parsed.t3codeCommitHash === "string"
      ? parsed.t3codeCommitHash
      : null;
  } catch {
    return null;
  }
};

/** The version of the build waiting in the stage directory, if it is not this app's build. */
export function stagedForkBuildVersion(currentVersion: string): string | null {
  try {
    const staged = NodeFS.readdirSync(NodePath.join(STAGE_DIR, "new")).find((name) =>
      name.endsWith(".app"),
    );
    if (staged === undefined) return null;
    const contents = NodePath.join(STAGE_DIR, "new", staged, "Contents");
    const version = plistString(
      NodeFS.readFileSync(NodePath.join(contents, "Info.plist"), "utf8"),
      "CFBundleShortVersionString",
    );
    if (version === null) return null;
    // Rebuilds on one nightly share a version; the stamped commit tells them apart.
    const stagedCommit = stampedCommit(
      NodePath.join(contents, "Resources", "app.asar", "package.json"),
    );
    const runningCommit = stampedCommit(NodePath.join(app.getAppPath(), "package.json"));
    const differs =
      stagedCommit !== null && runningCommit !== null
        ? stagedCommit !== runningCommit
        : version !== currentVersion;
    return differs ? version : null;
  } catch {
    return null;
  }
}

/** What fork/mac.sh says the staged build changed, one item per line. */
export function stagedForkBuildNotes(): ReadonlyArray<string> {
  try {
    return NodeFS.readFileSync(NodePath.join(STAGE_DIR, "notes.txt"), "utf8")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  } catch {
    return [];
  }
}

/**
 * Quits so the staged build goes in, then reopens. Starts its own waiter: the one
 * fork/mac.sh left may be gone after a reboot.
 */
export function restartIntoStagedForkBuild(): void {
  const script = NodePath.join(STAGE_DIR, "install.sh");
  const appName = NodePath.basename(
    NodePath.dirname(NodePath.dirname(NodePath.dirname(app.getPath("exe")))),
    ".app",
  );
  NodeFS.writeFileSync(NodePath.join(STAGE_DIR, "relaunch"), "");
  NodeChildProcess.spawn("/bin/bash", [script, appName, STAGE_DIR, "swap-when-quit"], {
    detached: true,
    stdio: "ignore",
  }).unref();
  app.quit();
}
