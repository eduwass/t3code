// Fork-only: the devbox runs a fork build named past the real nightlies (run >= 900000,
// see fork/server.sh). Upstream builds lack the fork's server patches (paired-device
// sessions among them), so `t3 update` onto one logs out every device. Refuse unless asked.
export const FORK_RUN_MIN = 900_000;

export const isForkBuild = (version: string | undefined): boolean => {
  const run = version?.match(/\.(\d+)$/)?.[1];
  return run !== undefined && Number(run) >= FORK_RUN_MIN;
};

export const forkUpdateRefusal = (input: {
  readonly running: ReadonlyArray<string | undefined>;
  readonly target: string;
  readonly environment: Readonly<Record<string, string | undefined>>;
}): string | undefined => {
  const fork = input.running.find(isForkBuild);
  if (fork === undefined || isForkBuild(input.target) || input.environment.T3_LEAVE_FORK === "1") {
    return undefined;
  }
  return [
    `This machine runs the fork build ${fork}; t3@${input.target} is upstream and would drop the fork's patches.`,
    "Update with fork/catchup.sh start in the fork checkout instead.",
    "To leave the fork on purpose, run again with T3_LEAVE_FORK=1.",
  ].join("\n");
};
