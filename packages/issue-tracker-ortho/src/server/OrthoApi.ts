/**
 * Ortho's Linear-compatible GraphQL API (`/graphql`), signed with the API key and Server URL
 * saved in Settings. Every operation mirrors the GraphQL contract T3 uses against Linear.
 */
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import {
  IssueTrackerError,
  type IssueTrackerCredential,
} from "@t3tools/source-control-core/server/IssueTracker";
import * as IssueTrackerHost from "@t3tools/source-control-core/server/IssueTrackerHost";

import { normalizeOrthoSite, ORTHO_KIND, orthoWorkspaceKey } from "../shared/issueUrl.ts";

export const KIND = ORTHO_KIND;
const REQUEST_TIMEOUT = "30 seconds";

const NullableString = Schema.NullOr(Schema.String);
const OptionalNullableString = Schema.optional(NullableString);

const OrthoUserSchema = Schema.Struct({
  id: Schema.String,
  name: OptionalNullableString,
  displayName: OptionalNullableString,
  email: OptionalNullableString,
  avatarUrl: OptionalNullableString,
});
export type OrthoUser = typeof OrthoUserSchema.Type;

const OrthoBotSchema = Schema.Struct({
  name: OptionalNullableString,
  userDisplayName: OptionalNullableString,
  avatarUrl: OptionalNullableString,
});
export type OrthoBot = typeof OrthoBotSchema.Type;

const OrthoWorkflowStateSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  type: Schema.String,
  position: Schema.optional(Schema.NullOr(Schema.Number)),
});
export type OrthoWorkflowState = typeof OrthoWorkflowStateSchema.Type;

const OrthoLabelSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  color: Schema.String,
});
export type OrthoLabel = typeof OrthoLabelSchema.Type;

const OrthoTeamLabelSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  color: Schema.String,
  description: OptionalNullableString,
});
export type OrthoTeamLabel = typeof OrthoTeamLabelSchema.Type;

const OrthoReactionSchema = Schema.Struct({
  id: Schema.String,
  emoji: Schema.String,
  user: Schema.NullOr(OrthoUserSchema),
});
export type OrthoReaction = typeof OrthoReactionSchema.Type;

const OrthoCommentSchema = Schema.Struct({
  id: Schema.String,
  body: Schema.String,
  createdAt: Schema.String,
  url: Schema.String,
  user: Schema.NullOr(OrthoUserSchema),
  botActor: Schema.optional(Schema.NullOr(OrthoBotSchema)),
  reactions: Schema.Array(OrthoReactionSchema),
});
export type OrthoComment = typeof OrthoCommentSchema.Type;

const OrthoPageInfoSchema = Schema.Struct({
  hasNextPage: Schema.Boolean,
  endCursor: NullableString,
});

const OrthoIssueSchema = Schema.Struct({
  id: Schema.String,
  identifier: Schema.String,
  number: Schema.Number,
  title: Schema.String,
  url: Schema.String,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  completedAt: NullableString,
  canceledAt: NullableString,
  state: OrthoWorkflowStateSchema,
  team: Schema.Struct({ key: Schema.String }),
  creator: Schema.NullOr(OrthoUserSchema),
  botActor: Schema.optional(Schema.NullOr(OrthoBotSchema)),
  assignee: Schema.NullOr(OrthoUserSchema),
  labels: Schema.Struct({ nodes: Schema.Array(OrthoLabelSchema) }),
});
export type OrthoIssue = typeof OrthoIssueSchema.Type;

const OrthoAttachmentSchema = Schema.Struct({
  url: Schema.String,
  title: Schema.String,
  sourceType: OptionalNullableString,
  metadata: Schema.optional(Schema.Unknown),
});
export type OrthoAttachment = typeof OrthoAttachmentSchema.Type;

const OrthoHistoryEntrySchema = Schema.Struct({
  id: Schema.String,
  createdAt: Schema.String,
  actor: Schema.NullOr(OrthoUserSchema),
  botActor: Schema.optional(Schema.NullOr(OrthoBotSchema)),
  fromState: Schema.NullOr(OrthoWorkflowStateSchema),
  toState: Schema.NullOr(OrthoWorkflowStateSchema),
  fromAssignee: Schema.NullOr(OrthoUserSchema),
  toAssignee: Schema.NullOr(OrthoUserSchema),
  addedLabels: Schema.optional(Schema.NullOr(Schema.Array(OrthoLabelSchema))),
  removedLabels: Schema.optional(Schema.NullOr(Schema.Array(OrthoLabelSchema))),
  fromTitle: OptionalNullableString,
  toTitle: OptionalNullableString,
});
export type OrthoHistoryEntry = typeof OrthoHistoryEntrySchema.Type;

const OrthoIssueDetailSchema = Schema.Struct({
  ...OrthoIssueSchema.fields,
  allLabels: Schema.Struct({ nodes: Schema.Array(OrthoLabelSchema) }),
  description: NullableString,
  team: Schema.Struct({
    key: Schema.String,
    states: Schema.Struct({ nodes: Schema.Array(OrthoWorkflowStateSchema) }),
  }),
  comments: Schema.Struct({
    nodes: Schema.Array(OrthoCommentSchema),
    pageInfo: OrthoPageInfoSchema,
  }),
  reactions: Schema.Array(OrthoReactionSchema),
  attachments: Schema.Struct({ nodes: Schema.Array(OrthoAttachmentSchema) }),
  history: Schema.Struct({ nodes: Schema.Array(OrthoHistoryEntrySchema) }),
});
export type OrthoIssueDetail = Omit<typeof OrthoIssueDetailSchema.Type, "allLabels"> & {
  readonly canonicalUrl: string;
};

const OrthoTemplateDataSchema = Schema.Struct({
  title: OptionalNullableString,
  description: Schema.optional(Schema.Unknown),
  descriptionData: Schema.optional(Schema.Unknown),
  labelIds: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
  assigneeId: OptionalNullableString,
});
export type OrthoTemplateData = typeof OrthoTemplateDataSchema.Type;
const decodeTemplateData = Schema.decodeUnknownOption(
  Schema.Union([Schema.fromJsonString(OrthoTemplateDataSchema), OrthoTemplateDataSchema]),
);

const RawTemplateSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  description: OptionalNullableString,
  content: OptionalNullableString,
  type: Schema.String,
  hasFormFields: Schema.optional(Schema.NullOr(Schema.Boolean)),
  templateData: Schema.optional(Schema.Unknown),
});

export interface OrthoTemplate extends Omit<typeof RawTemplateSchema.Type, "templateData"> {
  readonly templateData: OrthoTemplateData;
}

const RawTeamSchema = Schema.Struct({
  id: Schema.String,
  key: Schema.String,
  name: Schema.String,
  states: Schema.Struct({
    nodes: Schema.Array(OrthoWorkflowStateSchema),
    pageInfo: OrthoPageInfoSchema,
  }),
  labels: Schema.Struct({
    nodes: Schema.Array(OrthoTeamLabelSchema),
    pageInfo: OrthoPageInfoSchema,
  }),
  members: Schema.Struct({
    nodes: Schema.Array(OrthoUserSchema),
    pageInfo: OrthoPageInfoSchema,
  }),
  templates: Schema.Struct({
    nodes: Schema.Array(RawTemplateSchema),
  }),
});

export interface OrthoTeamScope {
  readonly siteOrigin: string;
  readonly workspaceSlug: string;
  readonly team: Omit<typeof RawTeamSchema.Type, "templates"> & {
    readonly templates: { readonly nodes: ReadonlyArray<OrthoTemplate> };
  };
  readonly workspaceLabels: ReadonlyArray<OrthoTeamLabel>;
  readonly truncated: boolean;
}

export interface OrthoViewerResult {
  readonly viewer: OrthoUser;
  readonly siteOrigin: string;
  readonly workspaceSlug: string;
  readonly workspace: string;
  readonly teams: ReadonlyArray<{
    readonly id: string;
    readonly key: string;
    readonly name: string;
  }>;
}

const GraphQLErrorSchema = Schema.Struct({
  message: Schema.String,
  extensions: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
});

const GraphQLEnvelope = <A, I, R>(data: Schema.Codec<A, I, R>) =>
  Schema.Struct({
    data: Schema.optional(Schema.NullOr(data)),
    errors: Schema.optional(Schema.Array(GraphQLErrorSchema)),
  });

const ViewerDataSchema = Schema.Struct({
  viewer: OrthoUserSchema,
  organization: Schema.Struct({ urlKey: Schema.String }),
  teams: Schema.Struct({
    nodes: Schema.Array(
      Schema.Struct({ id: Schema.String, key: Schema.String, name: Schema.String }),
    ),
  }),
});

const IssuesDataSchema = Schema.Struct({
  organization: Schema.Struct({ urlKey: Schema.String }),
  issues: Schema.Struct({
    nodes: Schema.Array(OrthoIssueSchema),
    pageInfo: OrthoPageInfoSchema,
  }),
});

const IssueDataSchema = Schema.Struct({
  organization: Schema.Struct({ urlKey: Schema.String }),
  issue: Schema.NullOr(OrthoIssueDetailSchema),
});

const CommentsDataSchema = Schema.Struct({
  issue: Schema.NullOr(
    Schema.Struct({
      comments: Schema.Struct({
        nodes: Schema.Array(OrthoCommentSchema),
        pageInfo: OrthoPageInfoSchema,
      }),
    }),
  ),
});

const TeamDataSchema = Schema.Struct({
  organization: Schema.Struct({ urlKey: Schema.String }),
  teams: Schema.Struct({ nodes: Schema.Array(RawTeamSchema) }),
  issueLabels: Schema.Struct({
    nodes: Schema.Array(OrthoTeamLabelSchema),
    pageInfo: OrthoPageInfoSchema,
  }),
});

const IssueCreateDataSchema = Schema.Struct({
  issueCreate: Schema.Struct({
    success: Schema.Boolean,
    issue: Schema.NullOr(Schema.Struct({ identifier: Schema.String, url: Schema.String })),
  }),
});

const SuccessField = <K extends string>(key: K) =>
  Schema.Struct({
    [key]: Schema.Struct({ success: Schema.Boolean }),
  } as Record<K, Schema.Struct<{ readonly success: typeof Schema.Boolean }>>);

const IssueReactionsDataSchema = Schema.Struct({
  issue: Schema.NullOr(Schema.Struct({ reactions: Schema.Array(OrthoReactionSchema) })),
});

const CommentReactionsDataSchema = Schema.Struct({
  comment: Schema.NullOr(
    Schema.Struct({
      issue: Schema.NullOr(Schema.Struct({ id: Schema.String })),
      reactions: Schema.Array(OrthoReactionSchema),
    }),
  ),
});

const FRAGMENTS = `
fragment OrthoUser on User { id name displayName email avatarUrl }
fragment OrthoBot on ActorBot { name userDisplayName avatarUrl }
fragment OrthoWorkflowState on WorkflowState { id name type position }
fragment OrthoLabel on IssueLabel { id name color }
fragment OrthoTeamLabel on IssueLabel { ...OrthoLabel description }
fragment OrthoReaction on Reaction { id emoji user { ...OrthoUser } }
fragment OrthoComment on Comment { id body createdAt url user { ...OrthoUser } botActor { ...OrthoBot } reactions { ...OrthoReaction } }
fragment OrthoIssue on Issue {
  id identifier number title url createdAt updatedAt completedAt canceledAt
  state { ...OrthoWorkflowState }
  team { key }
  creator { ...OrthoUser }
  botActor { ...OrthoBot }
  assignee { ...OrthoUser }
  labels { nodes { ...OrthoLabel } }
}
fragment OrthoPageInfo on PageInfo { hasNextPage endCursor }
`;

const OPERATIONS = {
  viewer: `${FRAGMENTS}
    query OrthoViewer {
      viewer { ...OrthoUser }
      organization { urlKey }
      teams(first: 250) { nodes { id key name } }
    }`,
  listIssues: `${FRAGMENTS}
    query OrthoIssues($first: Int!, $after: String, $filter: IssueFilter!, $orderBy: PaginationOrderBy!) {
      organization { urlKey }
      issues(first: $first, after: $after, filter: $filter, orderBy: $orderBy) {
        nodes { ...OrthoIssue }
        pageInfo { ...OrthoPageInfo }
      }
    }`,
  getIssue: `${FRAGMENTS}
    query OrthoIssue($id: String!, $comments: Int!) {
      organization { urlKey }
      issue(id: $id) {
        ...OrthoIssue
        allLabels: labels(first: 250) { nodes { ...OrthoLabel } }
        description
        team { key states(first: 100) { nodes { ...OrthoWorkflowState } } }
        comments(first: $comments, orderBy: createdAt) {
          nodes { ...OrthoComment }
          pageInfo { ...OrthoPageInfo }
        }
        reactions { ...OrthoReaction }
        attachments(first: 50) { nodes { url title sourceType metadata } }
        history(first: 100, orderBy: createdAt) {
          nodes {
            id createdAt
            actor { ...OrthoUser }
            botActor { ...OrthoBot }
            fromState { ...OrthoWorkflowState }
            toState { ...OrthoWorkflowState }
            fromAssignee { ...OrthoUser }
            toAssignee { ...OrthoUser }
            addedLabels { ...OrthoLabel }
            removedLabels { ...OrthoLabel }
            fromTitle toTitle
          }
        }
      }
    }`,
  getComments: `${FRAGMENTS}
    query OrthoComments($id: String!, $first: Int!, $after: String) {
      issue(id: $id) {
        comments(first: $first, after: $after, orderBy: createdAt) {
          nodes { ...OrthoComment }
          pageInfo { ...OrthoPageInfo }
        }
      }
    }`,
  getTeam: `${FRAGMENTS}
    query OrthoTeam($key: String!) {
      organization { urlKey }
      teams(first: 1, filter: { key: { eq: $key } }) {
        nodes {
          id key name
          states(first: 100) { nodes { ...OrthoWorkflowState } pageInfo { ...OrthoPageInfo } }
          labels(first: 250) { nodes { ...OrthoTeamLabel } pageInfo { ...OrthoPageInfo } }
          members(first: 250) { nodes { ...OrthoUser } pageInfo { ...OrthoPageInfo } }
          templates { nodes { id name description content type hasFormFields templateData } }
        }
      }
      issueLabels(first: 250, filter: { team: { null: true } }) {
        nodes { ...OrthoTeamLabel }
        pageInfo { ...OrthoPageInfo }
      }
    }`,
  createIssue: `
    mutation OrthoIssueCreate($input: IssueCreateInput!) {
      issueCreate(input: $input) { success issue { identifier url } }
    }`,
  updateIssue: `
    mutation OrthoIssueUpdate($id: String!, $input: IssueUpdateInput!) {
      issueUpdate(id: $id, input: $input) { success }
    }`,
  createComment: `
    mutation OrthoCommentCreate($input: CommentCreateInput!) {
      commentCreate(input: $input) { success }
    }`,
  createReaction: `
    mutation OrthoReactionCreate($input: ReactionCreateInput!) {
      reactionCreate(input: $input) { success }
    }`,
  deleteReaction: `
    mutation OrthoReactionDelete($id: String!) {
      reactionDelete(id: $id) { success }
    }`,
  issueReactions: `${FRAGMENTS}
    query OrthoIssueReactions($id: String!) {
      issue(id: $id) { reactions { ...OrthoReaction } }
    }`,
  commentReactions: `${FRAGMENTS}
    query OrthoCommentReactions($id: String!) {
      comment(id: $id) { issue { id } reactions { ...OrthoReaction } }
    }`,
} as const;

export type OrthoIssueFilter = Readonly<Record<string, unknown>>;

export class OrthoApi extends Context.Service<
  OrthoApi,
  {
    readonly viewer: (
      credential?: IssueTrackerCredential,
    ) => Effect.Effect<OrthoViewerResult, IssueTrackerError>;
    readonly listIssues: (input: {
      readonly filter: OrthoIssueFilter;
      readonly first: number;
      readonly after?: string | undefined;
      readonly orderBy: "updatedAt" | "createdAt";
    }) => Effect.Effect<
      {
        readonly nodes: ReadonlyArray<OrthoIssue & { readonly canonicalUrl: string }>;
        readonly nextCursor: string | null;
      },
      IssueTrackerError
    >;
    readonly getIssue: (
      identifier: string,
      comments: number,
    ) => Effect.Effect<OrthoIssueDetail | null, IssueTrackerError>;
    readonly getComments: (input: {
      readonly identifier: string;
      readonly first: number;
      readonly after: string;
    }) => Effect.Effect<
      { readonly nodes: ReadonlyArray<OrthoComment>; readonly nextCursor: string | null },
      IssueTrackerError
    >;
    readonly getTeam: (key: string) => Effect.Effect<OrthoTeamScope | null, IssueTrackerError>;
    readonly createIssue: (
      input: Readonly<Record<string, unknown>>,
    ) => Effect.Effect<{ readonly identifier: string; readonly url: string }, IssueTrackerError>;
    readonly updateIssue: (
      identifier: string,
      input: Readonly<Record<string, unknown>>,
    ) => Effect.Effect<void, IssueTrackerError>;
    readonly createComment: (input: {
      readonly issueId: string;
      readonly body: string;
    }) => Effect.Effect<void, IssueTrackerError>;
    readonly createReaction: (input: {
      readonly issueId?: string | undefined;
      readonly commentId?: string | undefined;
      readonly emoji: string;
    }) => Effect.Effect<void, IssueTrackerError>;
    readonly deleteReaction: (id: string) => Effect.Effect<void, IssueTrackerError>;
    readonly listReactions: (input: {
      readonly issueId?: string | undefined;
      readonly commentId?: string | undefined;
    }) => Effect.Effect<
      { readonly issueId: string | null; readonly reactions: ReadonlyArray<OrthoReaction> },
      IssueTrackerError
    >;
  }
>()("@t3tools/issue-tracker-ortho/server/OrthoApi") {}

const isIssueTrackerError = Schema.is(IssueTrackerError);

const fail = (
  operation: string,
  reason: IssueTrackerError["reason"],
  detail: string,
  extra: { readonly retryAt?: number; readonly cause?: unknown } = {},
) =>
  new IssueTrackerError({
    tracker: KIND,
    operation,
    reason,
    detail,
    ...(extra.retryAt === undefined ? {} : { retryAt: extra.retryAt }),
    ...(extra.cause === undefined ? {} : { cause: extra.cause }),
  });

const nextCursor = (pageInfo: {
  readonly hasNextPage: boolean;
  readonly endCursor: string | null;
}) => (pageInfo.hasNextPage ? pageInfo.endCursor : null);

function canonicalIssueUrl(siteOrigin: string, workspaceSlug: string, identifier: string): string {
  return `${siteOrigin}/${encodeURIComponent(workspaceSlug)}/issue/${encodeURIComponent(identifier)}`;
}

function workspaceSlugFromUrl(rawUrl: string): string | null {
  try {
    const segments = new URL(rawUrl).pathname.split("/").filter((segment) => segment.length > 0);
    if (segments[0] === "app" && segments[1] === "w" && segments[2] !== undefined)
      return segments[2];
    if (segments[0] === "w" && segments[1] !== undefined) return segments[1];
    if (segments[1] === "issue" && segments[0] !== undefined) return segments[0];
    return null;
  } catch {
    return null;
  }
}

function resetAtFromHeader(value: string | undefined, now: number): number | undefined {
  const resetAt = /^\d+$/u.test(value?.trim() ?? "") ? Number(value) : Number.NaN;
  return Number.isSafeInteger(resetAt) && resetAt > now ? resetAt : undefined;
}

export const make = Effect.gen(function* () {
  const httpClient = yield* HttpClient.HttpClient;
  const host = yield* IssueTrackerHost.IssueTrackerHost;

  const resolveCredential = Effect.fn("OrthoApi.resolveCredential")(function* (
    operation: string,
    override?: IssueTrackerCredential,
  ): Effect.fn.Return<{ readonly token: string; readonly siteOrigin: string }, IssueTrackerError> {
    const credential =
      override ??
      (yield* host.credentials
        .get(KIND)
        .pipe(
          Effect.flatMap(
            Effect.fromOption(() =>
              fail(operation, "unauthenticated", "Ortho is not connected on this server."),
            ),
          ),
        ));
    const siteOrigin = normalizeOrthoSite(credential.fields["site"] ?? "");
    if (siteOrigin === null) {
      return yield* fail(
        operation,
        "unauthenticated",
        "Enter a valid Ortho server URL, such as https://ortho.eduwass.dev.",
      );
    }
    const token = credential.token.trim();
    if (token === "") {
      return yield* fail(operation, "unauthenticated", "Enter an Ortho API key.");
    }
    return { token, siteOrigin };
  });

  const execute = Effect.fn("OrthoApi.execute")(function* <A, I>(
    operation: string,
    query: string,
    variables: Readonly<Record<string, unknown>>,
    dataSchema: Schema.Codec<A, I, never>,
    override?: IssueTrackerCredential,
  ): Effect.fn.Return<{ readonly data: A; readonly siteOrigin: string }, IssueTrackerError> {
    yield* Effect.annotateCurrentSpan({ "ortho.operation": operation });
    const { token, siteOrigin } = yield* resolveCredential(operation, override);
    const endpoint = `${siteOrigin}/graphql`;
    const request = HttpClientRequest.post(endpoint).pipe(
      HttpClientRequest.setHeader("authorization", token),
      HttpClientRequest.setHeader("content-type", "application/json"),
      HttpClientRequest.bodyJsonUnsafe({ query, variables }),
    );
    const response = yield* httpClient.execute(request).pipe(
      Effect.timeoutOrElse({
        duration: REQUEST_TIMEOUT,
        orElse: () => Effect.fail(fail(operation, "failed", `Ortho at ${siteOrigin} timed out.`)),
      }),
      Effect.mapError((cause) =>
        isIssueTrackerError(cause)
          ? cause
          : fail(operation, "failed", `Ortho at ${siteOrigin} could not be reached.`, { cause }),
      ),
    );
    const now = yield* Clock.currentTimeMillis;
    const rawBody = yield* response.json.pipe(Effect.orElseSucceed(() => null));
    const decoded = Schema.decodeUnknownOption(GraphQLEnvelope(dataSchema))(rawBody);
    const errors = Option.isSome(decoded) ? (decoded.value.errors ?? []) : [];
    const hasCode = (code: string) => errors.some((error) => error.extensions?.["code"] === code);
    if (response.status === 429 || hasCode("RATELIMITED")) {
      const retryAt = resetAtFromHeader(
        response.headers["x-ratelimit-requests-reset"] ??
          response.headers["x-ratelimit-complexity-reset"],
        now,
      );
      return yield* fail(
        operation,
        "rate-limited",
        "Ortho's rate limit was reached.",
        retryAt === undefined ? {} : { retryAt },
      );
    }
    if (response.status === 401 || response.status === 403 || hasCode("AUTHENTICATION_ERROR")) {
      return yield* fail(operation, "unauthenticated", "Ortho rejected the API key.");
    }
    if (errors.length > 0) {
      return yield* fail(
        operation,
        "failed",
        errors[0]?.message.trim() || "Ortho refused the request.",
      );
    }
    if (response.status >= 400) {
      return yield* fail(
        operation,
        "failed",
        `Ortho returned HTTP ${response.status} with an unexpected body.`,
      );
    }
    if (Option.isNone(decoded) || decoded.value.data == null) {
      return yield* fail(operation, "failed", "Ortho returned an unexpected body.");
    }
    return { data: decoded.value.data, siteOrigin };
  });

  return OrthoApi.of({
    viewer: Effect.fn("OrthoApi.viewer")((credential?: IssueTrackerCredential) =>
      execute("viewer", OPERATIONS.viewer, {}, ViewerDataSchema, credential).pipe(
        Effect.map(({ data, siteOrigin }) => ({
          viewer: data.viewer,
          siteOrigin,
          workspaceSlug: data.organization.urlKey,
          workspace: orthoWorkspaceKey(siteOrigin, data.organization.urlKey),
          teams: data.teams.nodes,
        })),
      ),
    ),

    listIssues: Effect.fn("OrthoApi.listIssues")((input) =>
      execute(
        "listIssues",
        OPERATIONS.listIssues,
        {
          first: input.first,
          ...(input.after === undefined ? {} : { after: input.after }),
          filter: input.filter,
          orderBy: input.orderBy,
        },
        IssuesDataSchema,
      ).pipe(
        Effect.map(({ data, siteOrigin }) => ({
          nodes: data.issues.nodes.map((node) => ({
            ...node,
            canonicalUrl: canonicalIssueUrl(siteOrigin, data.organization.urlKey, node.identifier),
          })),
          nextCursor: nextCursor(data.issues.pageInfo),
        })),
      ),
    ),

    getIssue: Effect.fn("OrthoApi.getIssue")((identifier, comments) =>
      execute("getIssue", OPERATIONS.getIssue, { id: identifier, comments }, IssueDataSchema).pipe(
        Effect.map(({ data, siteOrigin }) => {
          const issue = data.issue;
          if (issue === null) return null;
          const { allLabels, ...rest } = issue;
          return {
            ...rest,
            labels: allLabels,
            canonicalUrl: canonicalIssueUrl(siteOrigin, data.organization.urlKey, issue.identifier),
          };
        }),
        Effect.catchIf(
          (error) => error.reason === "failed" && /\bentity not found\b/iu.test(error.detail),
          () => Effect.succeed(null),
        ),
      ),
    ),

    getComments: Effect.fn("OrthoApi.getComments")((input) =>
      execute(
        "getComments",
        OPERATIONS.getComments,
        { id: input.identifier, first: input.first, after: input.after },
        CommentsDataSchema,
      ).pipe(
        Effect.map(({ data }) => {
          const comments = data.issue?.comments;
          return comments === undefined
            ? { nodes: [], nextCursor: null }
            : { nodes: comments.nodes, nextCursor: nextCursor(comments.pageInfo) };
        }),
      ),
    ),

    getTeam: Effect.fn("OrthoApi.getTeam")((key) =>
      execute("getTeam", OPERATIONS.getTeam, { key }, TeamDataSchema).pipe(
        Effect.map(({ data, siteOrigin }) => {
          const team = data.teams.nodes[0];
          if (team === undefined) return null;
          const templates: OrthoTemplate[] = team.templates.nodes.map((template) => ({
            ...template,
            templateData: Option.getOrElse(decodeTemplateData(template.templateData), () => ({})),
          }));
          return {
            siteOrigin,
            workspaceSlug: data.organization.urlKey,
            team: { ...team, templates: { nodes: templates } },
            workspaceLabels: data.issueLabels.nodes,
            truncated:
              team.states.pageInfo.hasNextPage ||
              team.labels.pageInfo.hasNextPage ||
              team.members.pageInfo.hasNextPage ||
              data.issueLabels.pageInfo.hasNextPage,
          };
        }),
      ),
    ),

    createIssue: Effect.fn("OrthoApi.createIssue")((input) =>
      execute("createIssue", OPERATIONS.createIssue, { input }, IssueCreateDataSchema).pipe(
        Effect.flatMap(({ data, siteOrigin }) => {
          const created = data.issueCreate.issue;
          if (!data.issueCreate.success || created === null) {
            return Effect.fail(fail("createIssue", "failed", "Ortho did not create the issue."));
          }
          const slug = workspaceSlugFromUrl(created.url);
          return Effect.succeed({
            identifier: created.identifier,
            url:
              slug === null ? created.url : canonicalIssueUrl(siteOrigin, slug, created.identifier),
          });
        }),
      ),
    ),

    updateIssue: Effect.fn("OrthoApi.updateIssue")((identifier, input) =>
      execute(
        "updateIssue",
        OPERATIONS.updateIssue,
        { id: identifier, input },
        SuccessField("issueUpdate"),
      ).pipe(
        Effect.flatMap(({ data }) =>
          data.issueUpdate.success
            ? Effect.void
            : Effect.fail(fail("updateIssue", "failed", "Ortho did not update the issue.")),
        ),
      ),
    ),

    createComment: Effect.fn("OrthoApi.createComment")((input) =>
      execute(
        "createComment",
        OPERATIONS.createComment,
        { input },
        SuccessField("commentCreate"),
      ).pipe(
        Effect.flatMap(({ data }) =>
          data.commentCreate.success
            ? Effect.void
            : Effect.fail(fail("createComment", "failed", "Ortho did not post the comment.")),
        ),
      ),
    ),

    createReaction: Effect.fn("OrthoApi.createReaction")((input) =>
      execute(
        "createReaction",
        OPERATIONS.createReaction,
        { input },
        SuccessField("reactionCreate"),
      ).pipe(
        Effect.flatMap(({ data }) =>
          data.reactionCreate.success
            ? Effect.void
            : Effect.fail(fail("createReaction", "failed", "Ortho did not save the reaction.")),
        ),
      ),
    ),

    deleteReaction: Effect.fn("OrthoApi.deleteReaction")((id) =>
      execute(
        "deleteReaction",
        OPERATIONS.deleteReaction,
        { id },
        SuccessField("reactionDelete"),
      ).pipe(
        Effect.flatMap(({ data }) =>
          data.reactionDelete.success
            ? Effect.void
            : Effect.fail(fail("deleteReaction", "failed", "Ortho did not remove the reaction.")),
        ),
      ),
    ),

    listReactions: Effect.fn("OrthoApi.listReactions")((input) =>
      input.commentId !== undefined
        ? execute(
            "listReactions",
            OPERATIONS.commentReactions,
            { id: input.commentId },
            CommentReactionsDataSchema,
          ).pipe(
            Effect.map(({ data }) => ({
              issueId: data.comment?.issue?.id ?? null,
              reactions: data.comment?.reactions ?? [],
            })),
          )
        : execute(
            "listReactions",
            OPERATIONS.issueReactions,
            { id: input.issueId ?? "" },
            IssueReactionsDataSchema,
          ).pipe(
            Effect.map(({ data }) => ({
              issueId: input.issueId ?? null,
              reactions: data.issue?.reactions ?? [],
            })),
          ),
    ),
  });
});

export const layer = Layer.effect(OrthoApi, make);
