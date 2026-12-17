import * as Cache from "effect/Cache";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { IssueTrackerKind } from "@t3tools/contracts/issue";
import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import {
  isStandaloneIssueTracker,
  type IssueTrackerApi,
  type StandaloneIssueTrackerApi,
} from "@t3tools/source-control-core/server/IssueTracker";

import { ServerSettingsService } from "../serverSettings.ts";
import * as BuiltInDrivers from "../sourceControl/builtInDrivers.ts";
import * as IssueTrackerHostLive from "./IssueTrackerHostLive.ts";

export class IssueTrackerRegistry extends Context.Service<
  IssueTrackerRegistry,
  {
    /** Null for a kind with no implementation, which the service reports as unsupported. */
    readonly get: (kind: IssueTrackerKind) => Effect.Effect<IssueTrackerApi | null>;
    /** The trackers a user connects with a credential of their own, in registration order. */
    readonly standalone: Effect.Effect<ReadonlyArray<StandaloneIssueTrackerApi>>;
    readonly standaloneKinds: ReadonlyArray<IssueTrackerKind>;
  }
>()("t3/issue/IssueTrackerRegistry") {}

/** Exported for tests, which stand a registry up from trackers they supply themselves. */
export function fromTrackers(
  trackers: ReadonlyArray<IssueTrackerApi>,
): IssueTrackerRegistry["Service"] {
  const byKind = new Map(trackers.map((tracker) => [tracker.kind, tracker]));
  return {
    get: (kind) => Effect.succeed(byKind.get(kind) ?? null),
    standalone: Effect.succeed(trackers.filter(isStandaloneIssueTracker)),
    standaloneKinds: trackers.filter(isStandaloneIssueTracker).map((tracker) => tracker.kind),
  };
}

const ORTHO_KIND = IssueTrackerKind.make("ortho");

/** Trackers that are not a git host's own. Each signs requests with a credential from Settings. */
const STANDALONE_TRACKERS = new Map([
  [IssueTrackerKind.make("linear"), () => import("@t3tools/issue-tracker-linear/server/driver")],
  [IssueTrackerKind.make("jira"), () => import("@t3tools/issue-tracker-jira/server/driver")],
  [ORTHO_KIND, () => import("@t3tools/issue-tracker-ortho/server/driver")],
]);

const make = Effect.gen(function* () {
  const drivers = yield* BuiltInDrivers.SourceControlDrivers;
  const serverSettings = yield* Effect.serviceOption(ServerSettingsService);
  const standaloneKinds = [...STANDALONE_TRACKERS.keys()];
  const trackers = yield* Cache.makeWith(
    (kind: IssueTrackerKind) =>
      Effect.promise(STANDALONE_TRACKERS.get(kind)!).pipe(Effect.flatMap((module) => module.make)),
    {
      capacity: Number.POSITIVE_INFINITY,
      // A failed import is retried by the next request instead of lasting until restart.
      timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.infinity : Duration.zero),
    },
  );
  // T3 Space fork: Ortho sits behind a server-scoped Labs switch (enabled by default).
  const isEnabled = (kind: IssueTrackerKind): Effect.Effect<boolean> => {
    if (kind !== ORTHO_KIND || Option.isNone(serverSettings)) return Effect.succeed(true);
    return serverSettings.value.getSettings.pipe(
      Effect.map((settings) => settings.orthoIntegrationEnabled),
      Effect.orElseSucceed(() => true),
    );
  };
  return IssueTrackerRegistry.of({
    get: Effect.fn("IssueTrackerRegistry.get")(function* (kind) {
      if (STANDALONE_TRACKERS.has(kind)) {
        return (yield* isEnabled(kind)) ? yield* Cache.get(trackers, kind) : null;
      }
      return yield* drivers
        .get(SourceControlProviderKind.make(kind))
        .pipe(Effect.map((instance) => instance?.issues ?? null));
    }),
    standalone: Effect.forEach(
      standaloneKinds,
      (kind): Effect.Effect<ReadonlyArray<StandaloneIssueTrackerApi>> =>
        isEnabled(kind).pipe(
          Effect.flatMap((enabled): Effect.Effect<ReadonlyArray<StandaloneIssueTrackerApi>> =>
            enabled
              ? Cache.get(trackers, kind).pipe(Effect.map((api) => [api]))
              : Effect.succeed([]),
          ),
        ),
    ).pipe(Effect.map((lists) => lists.flat())),
    standaloneKinds,
  });
});

export const layer = Layer.effect(IssueTrackerRegistry, make).pipe(
  Layer.provide(Layer.merge(BuiltInDrivers.layer, IssueTrackerHostLive.layer)),
);
