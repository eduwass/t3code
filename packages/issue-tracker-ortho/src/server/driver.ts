import * as Effect from "effect/Effect";

import * as OrthoApi from "./OrthoApi.ts";
import * as OrthoIssueTracker from "./OrthoIssueTracker.ts";

/**
 * Ortho as a standalone issue tracker over its Linear-compatible `/graphql` API, signed with
 * the per-environment API key and server URL saved in Settings.
 */
export const make = OrthoIssueTracker.make.pipe(
  Effect.provideServiceEffect(OrthoApi.OrthoApi, OrthoApi.make),
);
