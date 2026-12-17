/**
 * Ortho as a standalone issue tracker. Talks to a user-configured Ortho server's Linear-compatible
 * `/graphql` API using an API key and Server URL saved in Settings.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  type IssueActor,
  type IssueCapabilities,
  type IssueComment,
  type IssueEvent,
  type IssueExternalTemplate,
  type IssueLinkedPullRequest,
  type IssueReaction,
  type IssueReactionContent,
  type IssueState,
  type IssueTemplate,
  type IssueViewerPermissions,
  type StandaloneIssueTrackerDescriptor,
} from "@t3tools/contracts";
import {
  IssueTrackerError,
  type IssueInvolvementFilter,
  type StandaloneIssueTrackerApi,
  type TrackerIssueSummary,
} from "@t3tools/source-control-core/server/IssueTracker";

import { ORTHO_HOST, parseOrthoIssueUrl } from "../shared/issueUrl.ts";
import * as OrthoApi from "./OrthoApi.ts";

const DESCRIPTOR: StandaloneIssueTrackerDescriptor = {
  tracker: OrthoApi.KIND,
  displayName: "Ortho",
  host: ORTHO_HOST,
  scopeNoun: "team",
  credential: {
    label: "API key",
    helpUrl: null,
    fields: [{ key: "site", label: "Server URL", placeholder: "https://ortho.eduwass.dev" }],
  },
};

const CAPABILITIES: IssueCapabilities = {
  create: true,
  edit: true,
  comment: true,
  labels: true,
  assignees: true,
  reactions: true,
  templates: true,
  linkedPullRequests: true,
  events: true,
  search: true,
};

const VIEWER_PERMISSIONS: IssueViewerPermissions = {
  setState: true,
  comment: true,
  edit: true,
  labels: true,
  assignees: true,
};

const COMMENTS_PAGE = 50;
const CLOSED_STATE_TYPES = ["completed", "canceled", "duplicate"];
const STATE_TYPE_ORDER = [
  "triage",
  "backlog",
  "unstarted",
  "started",
  "completed",
  "canceled",
  "duplicate",
];

function inWorkflowOrder(
  states: ReadonlyArray<OrthoApi.OrthoWorkflowState>,
): ReadonlyArray<OrthoApi.OrthoWorkflowState> {
  return states.toSorted(
    (a, b) =>
      STATE_TYPE_ORDER.indexOf(a.type) - STATE_TYPE_ORDER.indexOf(b.type) ||
      (a.position ?? 0) - (b.position ?? 0),
  );
}

/** Ortho accepts Linear's standard emoji shortnames on writes and returns them on reads. */
const EMOJI_NAME_BY_CONTENT: Record<IssueReactionContent, string> = {
  "thumbs-up": "+1",
  "thumbs-down": "-1",
  laugh: "smile",
  hooray: "tada",
  confused: "confused",
  heart: "heart",
  rocket: "rocket",
  eyes: "eyes",
};
const EMOJI_GLYPH_BY_CONTENT: Record<IssueReactionContent, string> = {
  "thumbs-up": "👍",
  "thumbs-down": "👎",
  laugh: "😄",
  hooray: "🎉",
  confused: "😕",
  heart: "❤️",
  rocket: "🚀",
  eyes: "👀",
};
const CONTENT_BY_EMOJI = new Map<string, IssueReactionContent>(
  [EMOJI_NAME_BY_CONTENT, EMOJI_GLYPH_BY_CONTENT].flatMap((spellings) =>
    Object.entries(spellings).map(
      ([content, emoji]) => [emoji, content as IssueReactionContent] as const,
    ),
  ),
);

function parseIdentifier(key: string): string | null {
  return /^[A-Za-z][A-Za-z0-9]*-[1-9]\d*$/.test(key.trim()) ? key.trim().toUpperCase() : null;
}

function toState(state: OrthoApi.OrthoWorkflowState): IssueState {
  return CLOSED_STATE_TYPES.includes(state.type)
    ? { category: "closed", name: state.name, closeReason: state.type }
    : { category: "open", name: state.name };
}

function toActor(user: OrthoApi.OrthoUser): IssueActor {
  return {
    login: user.displayName || user.id,
    name: user.name ?? null,
    avatarUrl: user.avatarUrl ?? null,
  };
}

function actorOf(
  user: OrthoApi.OrthoUser | null,
  bot: OrthoApi.OrthoBot | null | undefined,
): IssueActor | null {
  if (user !== null) return toActor(user);
  const name = bot?.userDisplayName ?? bot?.name;
  if (bot == null || !name) return null;
  return { isBot: true, login: bot.name ?? name, name, avatarUrl: bot.avatarUrl ?? null };
}

function userName(user: OrthoApi.OrthoUser): string {
  return user.displayName || user.name || user.email || user.id;
}

function toSummary(
  issue: OrthoApi.OrthoIssue & { readonly canonicalUrl: string },
  commentCount = 0,
): TrackerIssueSummary {
  return {
    key: issue.identifier,
    displayKey: issue.identifier,
    title: issue.title,
    url: issue.canonicalUrl,
    author: actorOf(issue.creator, issue.botActor),
    state: toState(issue.state),
    createdAt: issue.createdAt,
    updatedAt: issue.updatedAt,
    closedAt: issue.completedAt ?? issue.canceledAt ?? null,
    assignees: issue.assignee === null ? [] : [toActor(issue.assignee)],
    labels: issue.labels.nodes.map((label) => ({ name: label.name, color: label.color })),
    commentCount,
  };
}

function toReactions(
  reactions: ReadonlyArray<OrthoApi.OrthoReaction>,
  viewerId: string | null,
): IssueReaction[] {
  const grouped = new Map<IssueReactionContent, IssueReaction>();
  for (const reaction of reactions) {
    const content = CONTENT_BY_EMOJI.get(reaction.emoji);
    if (content === undefined) continue;
    const mine = reaction.user !== null && reaction.user.id === viewerId;
    const existing = grouped.get(content);
    const actor = reaction.user === null || mine ? [] : [userName(reaction.user)];
    grouped.set(
      content,
      existing === undefined
        ? { content, count: 1, actors: actor, viewerHasReacted: mine }
        : {
            ...existing,
            count: existing.count + 1,
            actors: [...existing.actors, ...actor],
            viewerHasReacted: existing.viewerHasReacted || mine,
          },
    );
  }
  return [...grouped.values()];
}

function toComment(comment: OrthoApi.OrthoComment, viewerId: string | null): IssueComment {
  return {
    id: comment.id,
    author: actorOf(comment.user, comment.botActor),
    body: comment.body,
    createdAt: comment.createdAt,
    url: comment.url,
    reactions: toReactions(comment.reactions, viewerId),
  };
}

function toEvents(history: ReadonlyArray<OrthoApi.OrthoHistoryEntry>): IssueEvent[] {
  const events: IssueEvent[] = [];
  for (const entry of history) {
    const actor = actorOf(entry.actor, entry.botActor);
    const add = (kind: IssueEvent["kind"], detail: string | null, suffix: string) =>
      events.push({ id: `${entry.id}:${suffix}`, kind, actor, createdAt: entry.createdAt, detail });
    if (entry.toState !== null && entry.toState.id !== entry.fromState?.id) {
      const wasClosed =
        entry.fromState !== null && CLOSED_STATE_TYPES.includes(entry.fromState.type);
      const isClosed = CLOSED_STATE_TYPES.includes(entry.toState.type);
      add(
        isClosed && !wasClosed ? "closed" : wasClosed && !isClosed ? "reopened" : "state-changed",
        entry.toState.name,
        "state",
      );
    }
    for (const label of entry.addedLabels ?? []) add("labeled", label.name, `label+${label.id}`);
    for (const label of entry.removedLabels ?? [])
      add("unlabeled", label.name, `label-${label.id}`);
    if (entry.fromAssignee !== null && entry.fromAssignee.id !== entry.toAssignee?.id)
      add("unassigned", userName(entry.fromAssignee), "unassigned");
    if (entry.toAssignee !== null && entry.toAssignee.id !== entry.fromAssignee?.id)
      add("assigned", userName(entry.toAssignee), "assigned");
    if (entry.toTitle != null && entry.toTitle !== entry.fromTitle)
      add("renamed", entry.toTitle, "title");
  }
  return events;
}

const PULL_REQUEST_URL =
  /^https:\/\/(?:github\.com\/([^/]+\/[^/]+)\/pull|gitlab\.com\/(.+?)\/-\/merge_requests)\/(\d+)\/?(?:[?#]|$)/u;

const isJsonObject = Schema.is(Schema.Record(Schema.String, Schema.Json));

function toLinkedPullRequests(
  attachments: ReadonlyArray<OrthoApi.OrthoAttachment>,
): IssueLinkedPullRequest[] {
  const seen = new Set<string>();
  return attachments.flatMap((attachment) => {
    const match = PULL_REQUEST_URL.exec(attachment.url);
    if (match === null || seen.has(attachment.url)) return [];
    seen.add(attachment.url);
    const fields = isJsonObject(attachment.metadata) ? attachment.metadata : {};
    const status = fields["status"];
    return [
      {
        repository: match[1] ?? match[2]!,
        number: Number(match[3]),
        title: attachment.title.trim() || attachment.url,
        url: attachment.url,
        state: status === "merged" ? "merged" : status === "closed" ? "closed" : "open",
        isDraft: status === "draft" || fields["draft"] === true,
        closesIssue: false,
      } as const,
    ];
  });
}

export function toTemplate(
  template: OrthoApi.OrthoTemplate,
  siteOrigin: string,
  workspaceSlug: string,
  teamKey: string,
  labelNames: ReadonlyMap<string, string>,
): { readonly template: IssueTemplate } | { readonly link: IssueExternalTemplate } {
  const data = template.templateData;
  const body = template.content ?? (typeof data.description === "string" ? data.description : null);
  if (template.hasFormFields || (body === null && data.descriptionData != null)) {
    const url = new URL(
      `${siteOrigin}/${encodeURIComponent(workspaceSlug)}/team/${encodeURIComponent(teamKey)}/new`,
    );
    url.searchParams.set("template", template.id);
    return { link: { name: template.name, about: template.description ?? "", url: url.href } };
  }
  return {
    template: {
      key: template.id,
      name: template.name,
      about: template.description ?? "",
      title: data.title ?? "",
      body: body ?? "",
      labels: (data.labelIds ?? []).flatMap((id) => {
        const name = labelNames.get(id);
        return name === undefined ? [] : [name];
      }),
      assignees: data.assigneeId ? [data.assigneeId] : [],
    },
  };
}

function involvementFilter(input: IssueInvolvementFilter): OrthoApi.OrthoIssueFilter {
  switch (input.involvement) {
    case "assigned":
      return { assignee: { displayName: { eq: input.viewer } } };
    case "authored":
      return { creator: { displayName: { eq: input.viewer } } };
    case "mentioned":
      return { subscribers: { some: { displayName: { eq: input.viewer } } } };
    case "all":
      return {};
  }
}

const notFound = (operation: string) =>
  new IssueTrackerError({
    tracker: OrthoApi.KIND,
    operation,
    reason: "not-found",
    detail: "Ortho has no issue by that identifier, or this account cannot see it.",
  });

const failed = (operation: string, detail: string) =>
  new IssueTrackerError({ tracker: OrthoApi.KIND, operation, reason: "failed", detail });

export const make: Effect.Effect<StandaloneIssueTrackerApi, never, OrthoApi.OrthoApi> = Effect.gen(
  function* () {
    const ortho = yield* OrthoApi.OrthoApi;

    const requireIdentifier = (operation: string, key: string) => {
      const identifier = parseIdentifier(key);
      return identifier === null ? Effect.fail(notFound(operation)) : Effect.succeed(identifier);
    };

    const requireTeamIssue = Effect.fn("OrthoIssueTracker.requireTeamIssue")(function* (
      operation: string,
      input: { readonly scope: string; readonly key: string },
    ) {
      const identifier = yield* requireIdentifier(operation, input.key);
      const issue = yield* ortho.getIssue(identifier, 1);
      if (issue === null) return yield* notFound(operation);
      const team = input.scope.trim().toUpperCase();
      if (issue.team.key !== team) {
        return yield* failed(
          operation,
          `${issue.identifier} belongs to Ortho team ${issue.team.key}, not ${team}.`,
        );
      }
      return issue;
    });

    const requireTeam = (operation: string, scope: string) =>
      ortho.getTeam(scope.trim().toUpperCase()).pipe(
        Effect.filterOrFail(
          (team): team is OrthoApi.OrthoTeamScope => team !== null,
          () => failed(operation, `No Ortho team has the key "${scope}".`),
        ),
      );

    const labelIds = (
      operation: string,
      scope: OrthoApi.OrthoTeamScope,
      names: ReadonlyArray<string>,
    ) =>
      Effect.forEach(names, (name) => {
        const match = [...scope.team.labels.nodes, ...scope.workspaceLabels].find(
          (label) => label.name.toLowerCase() === name.trim().toLowerCase(),
        );
        return match === undefined
          ? Effect.fail(failed(operation, `Ortho has no label named "${name}" for this team.`))
          : Effect.succeed(match.id);
      });

    const assigneeId = (
      operation: string,
      scope: OrthoApi.OrthoTeamScope,
      assignees: ReadonlyArray<string>,
    ): Effect.Effect<string | null, IssueTrackerError> => {
      const [first, ...rest] = assignees;
      if (first === undefined) return Effect.succeed(null);
      if (rest.length > 0)
        return Effect.fail(failed(operation, "An Ortho issue has one assignee at most."));
      const member = scope.team.members.nodes.find(
        (user) =>
          user.id === first ||
          user.email?.toLowerCase() === first.toLowerCase() ||
          user.displayName?.toLowerCase() === first.toLowerCase(),
      );
      return member === undefined
        ? Effect.fail(failed(operation, `"${first}" is not a member of this Ortho team.`))
        : Effect.succeed(member.id);
    };

    const viewerId: Effect.Effect<string | null> = ortho.viewer().pipe(
      Effect.map((data) => data.viewer.id),
      Effect.orElseSucceed(() => null),
    );

    const api: StandaloneIssueTrackerApi = {
      kind: OrthoApi.KIND,
      capabilities: CAPABILITIES,
      standalone: DESCRIPTOR,
      parseIssueUrl: parseOrthoIssueUrl,

      probeCredential: (credential) =>
        ortho.viewer(credential).pipe(
          Effect.map((data) => ({
            account: userName(data.viewer),
            workspace: data.workspace,
            scopes: data.teams.map((team) => ({ key: team.key, name: team.name })),
          })),
        ),

      getViewer: () => ortho.viewer().pipe(Effect.map((data) => toActor(data.viewer).login)),

      listIssues: Effect.fn("OrthoIssueTracker.listIssues")((input) => {
        const team = input.scope.trim().toUpperCase();
        const reference =
          input.query === undefined
            ? null
            : /^(?:([A-Za-z][A-Za-z0-9]*)-|#)?(\d+)$/.exec(input.query.trim());
        const number =
          reference !== null && (reference[1] === undefined || reference[1].toUpperCase() === team)
            ? Number(reference[2])
            : undefined;
        const clauses: OrthoApi.OrthoIssueFilter[] = [
          ...(input.assignee === undefined
            ? []
            : [{ assignee: { displayName: { eq: input.assignee } } }]),
          ...(input.labels ?? []).map((name) => ({ labels: { some: { name: { eq: name } } } })),
        ];
        const filter: OrthoApi.OrthoIssueFilter = {
          team: { key: { eq: team } },
          ...involvementFilter(input),
          ...(input.state === "all"
            ? {}
            : {
                state: {
                  type:
                    input.state === "closed"
                      ? { in: CLOSED_STATE_TYPES }
                      : { nin: CLOSED_STATE_TYPES },
                },
              }),
          ...(clauses.length === 0 ? {} : { and: clauses }),
          ...(input.query === undefined
            ? {}
            : {
                or: [
                  { title: { containsIgnoreCase: input.query } },
                  { description: { containsIgnoreCase: input.query } },
                  ...(number === undefined ? [] : [{ number: { eq: number } }]),
                ],
              }),
        };
        return ortho
          .listIssues({
            filter,
            first: input.limit,
            after: input.cursor,
            orderBy: input.sort === "created" ? "createdAt" : "updatedAt",
          })
          .pipe(
            Effect.map((page) => ({
              items: page.nodes.map((node) => toSummary(node)),
              nextCursor: page.nextCursor,
            })),
          );
      }),

      getIssue: Effect.fn("OrthoIssueTracker.getIssue")(function* (input) {
        const identifier = yield* requireIdentifier("getIssue", input.key);
        const [issue, me] = yield* Effect.all(
          [
            ortho.getIssue(identifier, COMMENTS_PAGE).pipe(
              Effect.filterOrElse(
                (found) => found !== null,
                () => notFound("getIssue"),
              ),
            ),
            ortho.viewer().pipe(
              Effect.map((data) => data.viewer),
              Effect.orElseSucceed(() => null),
            ),
          ],
          { concurrency: 2 },
        );
        const viewer = me?.id ?? null;
        return {
          ...toSummary(issue, issue.comments.nodes.length),
          body: issue.description ?? "",
          viewer: me === null ? null : toActor(me).login,
          viewerPermissions: VIEWER_PERMISSIONS,
          states: inWorkflowOrder(issue.team.states.nodes).map(toState),
          reactions: toReactions(issue.reactions, viewer),
          comments: issue.comments.nodes.map((comment) => toComment(comment, viewer)),
          commentsCursor: issue.comments.pageInfo.hasNextPage
            ? issue.comments.pageInfo.endCursor
            : null,
          events: toEvents(issue.history.nodes),
          linkedPullRequests: toLinkedPullRequests(issue.attachments.nodes),
        };
      }),

      getComments: Effect.fn("OrthoIssueTracker.getComments")(function* (input) {
        const identifier = yield* requireIdentifier("getComments", input.key);
        const page = yield* ortho.getComments({
          identifier,
          first: COMMENTS_PAGE,
          after: input.cursor,
        });
        const viewer = page.nodes.some((comment) => comment.reactions.length > 0)
          ? yield* viewerId
          : null;
        return {
          comments: page.nodes.map((comment) => toComment(comment, viewer)),
          nextCursor: page.nextCursor,
        };
      }),

      create: Effect.fn("OrthoIssueTracker.create")(function* (input) {
        const scope = yield* requireTeam("create", input.scope);
        const labels = yield* labelIds("create", scope, input.labels);
        const assignee = yield* assigneeId("create", scope, input.assignees);
        const created = yield* ortho.createIssue({
          teamId: scope.team.id,
          title: input.title,
          description: input.body,
          labelIds: labels,
          ...(assignee === null ? {} : { assigneeId: assignee }),
        });
        return { key: created.identifier, displayKey: created.identifier, url: created.url };
      }),

      comment: Effect.fn("OrthoIssueTracker.comment")(function* (input) {
        const issue = yield* requireTeamIssue("comment", input);
        yield* ortho.createComment({ issueId: issue.id, body: input.body });
      }),

      update: Effect.fn("OrthoIssueTracker.update")(function* (input) {
        const { identifier } = yield* requireTeamIssue("update", input);
        const scope =
          input.labels !== undefined || input.assignees !== undefined
            ? yield* requireTeam("update", input.scope)
            : null;
        yield* ortho.updateIssue(identifier, {
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.body === undefined ? {} : { description: input.body }),
          ...(scope === null || input.labels === undefined
            ? {}
            : { labelIds: yield* labelIds("update", scope, input.labels) }),
          ...(scope === null || input.assignees === undefined
            ? {}
            : { assigneeId: yield* assigneeId("update", scope, input.assignees) }),
        });
      }),

      setState: Effect.fn("OrthoIssueTracker.setState")(function* (input) {
        const { identifier } = yield* requireTeamIssue("setState", input);
        const scope = yield* requireTeam("setState", input.scope);
        const wanted = scope.team.states.nodes.find((state) => state.name === input.state);
        if (wanted === undefined)
          return yield* failed("setState", `This team's workflow has no "${input.state}" state.`);
        yield* ortho.updateIssue(identifier, { stateId: wanted.id });
      }),

      setReaction: Effect.fn("OrthoIssueTracker.setReaction")(function* (input) {
        const issue = yield* requireTeamIssue("setReaction", input);
        const emoji = EMOJI_NAME_BY_CONTENT[input.content];
        const target =
          input.subjectId === undefined ? { issueId: issue.id } : { commentId: input.subjectId };
        const subject =
          input.subjectId === undefined && input.reacted
            ? null
            : yield* ortho.listReactions(target);
        if (subject !== null && subject.issueId !== issue.id) {
          return yield* failed("setReaction", "The comment does not belong to the selected issue.");
        }
        if (subject === null || input.reacted) {
          yield* ortho.createReaction({ ...target, emoji });
          return;
        }
        const viewer = yield* viewerId;
        const own = subject.reactions.find(
          (reaction) =>
            CONTENT_BY_EMOJI.get(reaction.emoji) === input.content && reaction.user?.id === viewer,
        );
        if (own !== undefined) yield* ortho.deleteReaction(own.id);
      }),

      listTemplates: (input) =>
        requireTeam("listTemplates", input.scope).pipe(
          Effect.map((scope) => {
            const labelNames = new Map(
              [...scope.team.labels.nodes, ...scope.workspaceLabels].map((label) => [
                label.id,
                label.name,
              ]),
            );
            const templates: IssueTemplate[] = [];
            const externalTemplates: IssueExternalTemplate[] = [];
            for (const template of scope.team.templates.nodes) {
              if (template.type !== "issue") continue;
              const mapped = toTemplate(
                template,
                scope.siteOrigin,
                scope.workspaceSlug,
                scope.team.key,
                labelNames,
              );
              if ("template" in mapped) templates.push(mapped.template);
              else externalTemplates.push(mapped.link);
            }
            return { templates, externalTemplates, blankIssuesEnabled: true };
          }),
        ),

      listCandidates: (input) =>
        requireTeam("listCandidates", input.scope).pipe(
          Effect.map((scope) => ({
            labels: [...scope.team.labels.nodes, ...scope.workspaceLabels].map((label) => ({
              name: label.name,
              color: label.color,
              description: label.description ?? null,
            })),
            assignees: scope.team.members.nodes.map((user) => ({ ...toActor(user), id: user.id })),
            truncated: scope.truncated,
          })),
        ),
    };
    return api;
  },
);
