import { IssueTrackerKind } from "@t3tools/contracts/issue";

export const ORTHO_KIND = IssueTrackerKind.make("ortho");
/** Logical host token stored in IssueRef.host; real server origin lives on the saved credential. */
export const ORTHO_HOST = "ortho";

const ISSUE_IDENTIFIER = /^([A-Z][A-Z0-9]*)-[1-9][0-9]*$/u;
const RESERVED_HOSTS = new Set(["linear.app", "github.com", "gitlab.com", "bitbucket.org"]);

/**
 * Normalizes a user-entered Ortho server address (e.g. `ortho.eduwass.dev`,
 * `https://ortho.eduwass.dev/ortho`, or `http://127.0.0.1:3000`) to its origin (`protocol//host`).
 * Rejects non-http(s) schemes and embedded credentials.
 */
export function normalizeOrthoSite(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//iu.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username !== "" || parsed.password !== "" || parsed.hostname === "") return null;
  return parsed.origin.toLowerCase();
}

/**
 * Canonical workspace identity for an Ortho server + workspace slug (`ortho.eduwass.dev/ortho`),
 * so accounts on different Ortho servers never collide on workspace slugs.
 */
export function orthoWorkspaceKey(siteOrigin: string, workspaceSlug: string): string {
  const host = new URL(siteOrigin).host.toLowerCase();
  return `${host}/${workspaceSlug.trim().toLowerCase()}`;
}

/**
 * Parses an Ortho issue URL in any of its shapes:
 * - `https://ortho.eduwass.dev/<workspace>/issue/ORT-123` (with optional `/<slug>`)
 * - `https://ortho.eduwass.dev/app/w/<workspace>/issue/ORT-123`
 * - `https://ortho.eduwass.dev/w/<workspace>/issue/ORT-123`
 */
export function parseOrthoIssueUrl(url: URL): {
  readonly host: string;
  readonly workspace: string;
  readonly scope: string;
  readonly key: string;
} | null {
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const hostname = url.hostname.toLowerCase();
  if (RESERVED_HOSTS.has(hostname) || hostname.endsWith(".atlassian.net")) return null;
  const segments = url.pathname.split("/").filter((segment) => segment.length > 0);
  let workspace: string | undefined;
  let resource: string | undefined;
  let rawKey: string | undefined;
  if (segments[0] === "app" && segments[1] === "w") {
    [, , workspace, resource, rawKey] = segments;
  } else if (segments[0] === "w") {
    [, workspace, resource, rawKey] = segments;
  } else {
    [workspace, resource, rawKey] = segments;
  }
  if (workspace === undefined || resource !== "issue" || rawKey === undefined) return null;
  const normalizedKey = rawKey.toUpperCase();
  const match = ISSUE_IDENTIFIER.exec(normalizedKey);
  if (match === null) return null;
  return {
    host: ORTHO_HOST,
    workspace: `${url.host.toLowerCase()}/${workspace.toLowerCase()}`,
    scope: match[1]!,
    key: normalizedKey,
  };
}
