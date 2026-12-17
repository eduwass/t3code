import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import type { IssueTrackerCredential } from "@t3tools/source-control-core/server/IssueTracker";
import * as IssueTrackerHost from "@t3tools/source-control-core/server/IssueTrackerHost";

import { normalizeOrthoSite, ORTHO_HOST, parseOrthoIssueUrl } from "../shared/issueUrl.ts";
import * as OrthoDriver from "./driver.ts";

interface RecordedRequest {
  readonly url: string;
  readonly authorization: string | undefined;
  readonly query: string;
  readonly variables: Record<string, unknown>;
}

const VIEWER = {
  id: "u1",
  name: "Edu Wass",
  displayName: "eduwass",
  email: "edu@example.test",
  avatarUrl: null,
};

const STATE_TODO = { id: "s1", name: "Todo", type: "unstarted", position: 1 };
const STATE_DONE = { id: "s2", name: "Done", type: "completed", position: 2 };

function makeIssue(overrides: Record<string, unknown> = {}) {
  return {
    id: "iss-1",
    identifier: "ORT-42",
    number: 42,
    title: "Add native Ortho tracker",
    url: "https://ortho.eduwass.dev/app/w/ortho/issue/iss-1",
    createdAt: "2026-12-17T09:00:00.000Z",
    updatedAt: "2026-12-17T10:00:00.000Z",
    completedAt: null,
    canceledAt: null,
    state: STATE_TODO,
    team: { key: "ORT" },
    creator: VIEWER,
    botActor: null,
    assignee: VIEWER,
    labels: { nodes: [{ id: "l1", name: "feature", color: "#5E6AD2" }] },
    ...overrides,
  };
}

function fakeOrtho(
  handlers: Readonly<Record<string, (variables: Record<string, unknown>) => unknown>>,
  credential: IssueTrackerCredential | null = {
    token: "ortho_tok",
    fields: { site: "https://ortho.eduwass.dev" },
  },
) {
  const requests: RecordedRequest[] = [];
  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      const body =
        request.body._tag === "Uint8Array"
          ? (JSON.parse(new TextDecoder().decode(request.body.body)) as {
              query: string;
              variables?: Record<string, unknown>;
            })
          : { query: "", variables: {} };
      const opMatch = /(?:query|mutation)\s+(\w+)/u.exec(body.query);
      const opName = opMatch?.[1] ?? "";
      requests.push({
        url: request.url,
        authorization: request.headers["authorization"],
        query: opName,
        variables: body.variables ?? {},
      });
      const handler = handlers[opName];
      const payload =
        handler === undefined
          ? { errors: [{ message: `Unhandled operation ${opName}` }] }
          : { data: handler(body.variables ?? {}) };
      return HttpClientResponse.fromWeb(
        request,
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }),
  );
  const hostLayer = Layer.succeed(IssueTrackerHost.IssueTrackerHost, {
    credentials: {
      get: () => Effect.succeed(Option.fromNullishOr(credential)),
    },
  });
  const tracker = OrthoDriver.make.pipe(
    Effect.provide(Layer.merge(Layer.succeed(HttpClient.HttpClient, client), hostLayer)),
  );
  return { tracker, requests };
}

describe("Ortho issue URL parsing", () => {
  it("normalizes bare domains, https URLs with paths, and local http origins", () => {
    expect(normalizeOrthoSite("ortho.eduwass.dev")).toBe("https://ortho.eduwass.dev");
    expect(normalizeOrthoSite("https://ortho.eduwass.dev/ortho/team/ORT/all")).toBe(
      "https://ortho.eduwass.dev",
    );
    expect(normalizeOrthoSite("http://127.0.0.1:3000/")).toBe("http://127.0.0.1:3000");
    expect(normalizeOrthoSite("ftp://ortho.eduwass.dev")).toBeNull();
    expect(normalizeOrthoSite("https://user:pass@ortho.eduwass.dev")).toBeNull();
  });

  it("parses browser and GraphQL Ortho issue URLs while skipping Linear/GitHub/Jira", () => {
    expect(
      parseOrthoIssueUrl(new URL("https://ortho.eduwass.dev/ortho/issue/ORT-142/some-slug")),
    ).toEqual({
      host: ORTHO_HOST,
      workspace: "ortho.eduwass.dev/ortho",
      scope: "ORT",
      key: "ORT-142",
    });
    expect(
      parseOrthoIssueUrl(new URL("https://ortho.eduwass.dev/app/w/ortho/issue/ort-7")),
    ).toEqual({
      host: ORTHO_HOST,
      workspace: "ortho.eduwass.dev/ortho",
      scope: "ORT",
      key: "ORT-7",
    });
    expect(parseOrthoIssueUrl(new URL("http://127.0.0.1:3000/w/demo/issue/SYN-3"))).toEqual({
      host: ORTHO_HOST,
      workspace: "127.0.0.1:3000/demo",
      scope: "SYN",
      key: "SYN-3",
    });
    expect(parseOrthoIssueUrl(new URL("https://linear.app/ortho/issue/ORT-142"))).toBeNull();
    expect(parseOrthoIssueUrl(new URL("https://acme.atlassian.net/browse/ORT-142"))).toBeNull();
    expect(parseOrthoIssueUrl(new URL("https://github.com/eduwass/ortho/issues/902"))).toBeNull();
  });
});

describe("OrthoIssueTracker", () => {
  it.effect("probes credentials against the configured server URL and returns workspace key", () =>
    Effect.gen(function* () {
      const { tracker, requests } = fakeOrtho(
        {
          OrthoViewer: () => ({
            viewer: VIEWER,
            organization: { urlKey: "ortho" },
            teams: { nodes: [{ id: "t1", key: "ORT", name: "Ortho" }] },
          }),
        },
        null,
      );
      const api = yield* tracker;
      const probe = yield* api.probeCredential({
        token: "tok_ortho",
        fields: { site: "ortho.eduwass.dev" },
      });
      expect(probe).toEqual({
        account: "eduwass",
        workspace: "ortho.eduwass.dev/ortho",
        scopes: [{ key: "ORT", name: "Ortho" }],
      });
      expect(requests[0]?.url).toBe("https://ortho.eduwass.dev/graphql");
      expect(requests[0]?.authorization).toBe("tok_ortho");
    }),
  );

  it.effect(
    "lists, reads, creates issues with canonical browser URLs, and writes shortname reactions",
    () =>
      Effect.gen(function* () {
        const { tracker, requests } = fakeOrtho({
          OrthoViewer: () => ({
            viewer: VIEWER,
            organization: { urlKey: "ortho" },
            teams: { nodes: [{ id: "t1", key: "ORT", name: "Ortho" }] },
          }),
          OrthoIssues: () => ({
            organization: { urlKey: "ortho" },
            issues: {
              nodes: [makeIssue()],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          }),
          OrthoIssue: () => ({
            organization: { urlKey: "ortho" },
            issue: {
              ...makeIssue(),
              allLabels: { nodes: [{ id: "l1", name: "feature", color: "#5E6AD2" }] },
              description: "Wire Ortho into T3 Space",
              team: { key: "ORT", states: { nodes: [STATE_DONE, STATE_TODO] } },
              comments: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } },
              reactions: [{ id: "r1", emoji: "+1", user: VIEWER }],
              attachments: { nodes: [] },
              history: { nodes: [] },
            },
          }),
          OrthoTeam: () => ({
            organization: { urlKey: "ortho" },
            teams: {
              nodes: [
                {
                  id: "t1",
                  key: "ORT",
                  name: "Ortho",
                  states: {
                    nodes: [STATE_TODO, STATE_DONE],
                    pageInfo: { hasNextPage: false, endCursor: null },
                  },
                  labels: {
                    nodes: [{ id: "l1", name: "feature", color: "#5E6AD2", description: null }],
                    pageInfo: { hasNextPage: false, endCursor: null },
                  },
                  members: { nodes: [VIEWER], pageInfo: { hasNextPage: false, endCursor: null } },
                  templates: { nodes: [] },
                },
              ],
            },
            issueLabels: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } },
          }),
          OrthoIssueCreate: () => ({
            issueCreate: {
              success: true,
              issue: {
                identifier: "ORT-43",
                url: "https://ortho.eduwass.dev/app/w/ortho/issue/iss-43",
              },
            },
          }),
          OrthoReactionCreate: () => ({ reactionCreate: { success: true } }),
        });

        const api = yield* tracker;
        const list = yield* api.listIssues({
          cwd: "/tmp",
          host: ORTHO_HOST,
          scope: "ORT",
          state: "open",
          involvement: "all",
          sort: "updated",
          limit: 20,
        });
        expect(list.items[0]?.url).toBe("https://ortho.eduwass.dev/ortho/issue/ORT-42");

        const created = yield* api.create!({
          cwd: "/tmp",
          host: ORTHO_HOST,
          scope: "ORT",
          title: "New issue",
          body: "Body",
          labels: ["feature"],
          assignees: ["eduwass"],
        });
        expect(created).toEqual({
          key: "ORT-43",
          displayKey: "ORT-43",
          url: "https://ortho.eduwass.dev/ortho/issue/ORT-43",
        });

        yield* api.setReaction!({
          cwd: "/tmp",
          host: ORTHO_HOST,
          scope: "ORT",
          key: "ORT-42",
          content: "thumbs-up",
          reacted: true,
        });
        const reactionReq = requests.find((request) => request.query === "OrthoReactionCreate");
        expect(reactionReq?.variables["input"]).toEqual({ issueId: "iss-1", emoji: "+1" });
      }),
  );
});
