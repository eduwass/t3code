import { assert, it } from "@effect/vitest";

import { forkUpdateRefusal, isForkBuild } from "./forkUpdateGuard.ts";

const fork = "0.1.19-nightly.20261228.900001";
const upstream = "0.1.19-nightly.20261229.6965";

it("tells fork builds from upstream ones", () => {
  assert.isTrue(isForkBuild(fork));
  assert.isFalse(isForkBuild(upstream));
  assert.isFalse(isForkBuild("0.1.19"));
  assert.isFalse(isForkBuild(undefined));
});

it("refuses to move a fork build to upstream", () => {
  const reason = forkUpdateRefusal({
    running: [upstream, fork],
    target: upstream,
    environment: {},
  });
  assert.include(reason, "fork/catchup.sh");
});

it("allows fork to fork, upstream to upstream, and an explicit opt-out", () => {
  const next = "0.1.19-nightly.20261229.900001";
  assert.isUndefined(forkUpdateRefusal({ running: [fork], target: next, environment: {} }));
  assert.isUndefined(forkUpdateRefusal({ running: [upstream], target: upstream, environment: {} }));
  assert.isUndefined(
    forkUpdateRefusal({ running: [fork], target: upstream, environment: { T3_LEAVE_FORK: "1" } }),
  );
});
