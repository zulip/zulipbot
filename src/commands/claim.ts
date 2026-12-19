import { RequestError } from "@octokit/request-error";
import type { RestEndpointMethodTypes } from "@octokit/rest";
import { assertDefined } from "ts-extras";
import type { Bot } from "../bot.ts";
import type { CommandAliases, CommandPayload } from "./index.ts";

async function isLabeledForClaiming(
  bot: Bot,
  payload: CommandPayload,
  commenter: string,
  args: string,
) {
  const repositoryName = payload.repository.name;
  const repositoryOwner = payload.repository.owner.login;
  const number = payload.issue.number;

  assertDefined(payload.issue.labels);
  const labels = new Set(payload.issue.labels.map((label) => label.name));
  const warn = bot.config.issues.commands.assign.warn;
  const isPresent = warn.labels.some((label) => labels.has(label));
  const isAbsent = warn.labels.every((label) => !labels.has(label));
  const shouldAlert = warn.presence ? isPresent : isAbsent;

  if (
    shouldAlert &&
    (!warn.force || (warn.force && !args.includes("--force")))
  ) {
    const isOne = warn.labels.length === 1;
    const type = warn.force ? "claimWarning" : "claimBlock";
    const template = bot.templates.get(type);
    assertDefined(template);

    // Post the claimBlock warning at most once per issue.
    if (type === "claimBlock") {
      const warnings = await template.getComments(
        { owner: repositoryOwner, repo: repositoryName, issue_number: number },
        // Matches warnings posted before the template had a trailing marker.
        "You have attempted to claim an issue without the label",
      );
      if (warnings.length > 0) return false;
    }

    assertDefined(bot.config.auth.username);
    const comment = template.format({
      username: bot.config.auth.username,
      state: warn.presence ? "with" : "without",
      labelGrammar: `label${isOne ? "" : "s"}`,
      list: `"${warn.labels.join('", "')}"`,
      commenter,
      repositoryName,
      repositoryOwner,
    });

    await bot.octokit.issues.createComment({
      owner: repositoryOwner,
      repo: repositoryName,
      issue_number: number,
      body: comment,
    });

    return false;
  }

  return true;
}

export const run = async function (
  bot: Bot,
  payload: CommandPayload,
  commenter: string,
  args: string,
): Promise<
  | RestEndpointMethodTypes["issues"]["createComment"]["response"]
  | RestEndpointMethodTypes["repos"]["addCollaborator"]["response"]
  | undefined
> {
  const repositoryName = payload.repository.name;
  const repositoryOwner = payload.repository.owner.login;
  const number = payload.issue.number;

  if (
    payload.issue.assignees.some((assignee) => assignee?.login === commenter)
  ) {
    const error = "**ERROR:** You have already claimed this issue.";
    return bot.octokit.issues.createComment({
      owner: repositoryOwner,
      repo: repositoryName,
      issue_number: number,
      body: error,
    });
  }

  if (payload.issue.pull_request) {
    const template = bot.templates.get("claimPullRequest");
    assertDefined(template);
    const comment = template.format({
      commenter,
      repositoryName,
      repositoryOwner,
    });
    return bot.octokit.issues.createComment({
      owner: repositoryOwner,
      repo: repositoryName,
      issue_number: number,
      body: comment,
    });
  }

  if (payload.issue.state === "closed") {
    const error = "**ERROR:** You can't claim an issue that is already closed.";
    return bot.octokit.issues.createComment({
      owner: repoOwner,
      repo: repoName,
      issue_number: number,
      body: error,
    });
  }

  if (!(await isLabeledForClaiming(bot, payload, commenter, args))) {
    return;
  }

  // Checked after the labels, so that claims on an assigned issue that can't
  // be claimed anyway don't each get a reply.
  if (
    payload.issue.assignees.length >= bot.config.issues.commands.assign.limit
  ) {
    const template = bot.templates.get("multipleClaimWarning");
    assertDefined(template);
    const warn = template.format({ commenter });
    return bot.octokit.issues.createComment({
      owner: repositoryOwner,
      repo: repositoryName,
      issue_number: number,
      body: warn,
    });
  }

  try {
    await bot.octokit.repos.checkCollaborator({
      owner: repositoryOwner,
      repo: repositoryName,
      username: commenter,
    });
  } catch (error) {
    if (!(error instanceof RequestError) || error.status !== 404) {
      return bot.octokit.issues.createComment({
        owner: repositoryOwner,
        repo: repositoryName,
        issue_number: number,
        body: "**ERROR:** Unexpected response from GitHub API.",
      });
    }

    return invite(bot, payload, commenter);
  }

  // A commenter is considered a contributor if they have at least one commit
  // in the repository. So, fetching just one commit by the author is sufficient
  // to determine whether they are a contributor or not.
  const commenterCommitsResponse = await bot.octokit.repos.listCommits({
    owner: repositoryOwner,
    repo: repositoryName,
    author: commenter,
    per_page: 1,
  });

  return (
    commenterCommitsResponse.data.length > 0 // commenter is a contributor
      ? claim
      : validate
  )(bot, commenter, number, repositoryOwner, repositoryName);
};

async function invite(
  bot: Bot,
  payload: CommandPayload,
  commenter: string,
): Promise<
  | RestEndpointMethodTypes["issues"]["createComment"]["response"]
  | RestEndpointMethodTypes["repos"]["addCollaborator"]["response"]
> {
  const repositoryName = payload.repository.name;
  const repositoryOwner = payload.repository.owner.login;
  const number = payload.issue.number;

  const inviteKey = `${commenter}@${repositoryOwner}/${repositoryName}`;

  if (bot.invites.has(inviteKey)) {
    const template = bot.templates.get("inviteError");
    assertDefined(template);
    const error = template.format({
      commenter,
      repositoryName,
      repositoryOwner,
    });

    return bot.octokit.issues.createComment({
      owner: repositoryOwner,
      repo: repositoryName,
      issue_number: number,
      body: error,
    });
  }

  const perm = bot.config.issues.commands.assign.newContributors.permission;

  if (perm === null) {
    const error = "**ERROR:** `newContributors.permission` wasn't configured.";
    return bot.octokit.issues.createComment({
      owner: repositoryOwner,
      repo: repositoryName,
      issue_number: number,
      body: error,
    });
  }

  const template = bot.templates.get("contributorAddition");
  assertDefined(template);
  const comment = template.format({
    commenter,
    repositoryName,
    repositoryOwner,
  });

  await bot.octokit.issues.createComment({
    owner: repositoryOwner,
    repo: repositoryName,
    issue_number: number,
    body: comment,
  });

  bot.invites.set(inviteKey, number);

  return bot.octokit.repos.addCollaborator({
    owner: repositoryOwner,
    repo: repositoryName,
    username: commenter,
    permission: perm,
  });
}

async function validate(
  bot: Bot,
  commenter: string,
  number: number,
  repositoryOwner: string,
  repositoryName: string,
) {
  const limit = bot.config.issues.commands.assign.newContributors.restricted;
  let assignedCount = 0;

  for await (const response of bot.octokit.paginate.iterator(
    bot.octokit.issues.list,
    {
      filter: "all",
      labels: bot.config.activity.issues.inProgress,
    },
  )) {
    for (const issue of response.data) {
      if (issue.assignees?.find((assignee) => assignee.login === commenter)) {
        assignedCount++;
      }
    }

    if (assignedCount >= limit) break;
  }

  if (assignedCount >= limit) {
    const template = bot.templates.get("claimRestriction");
    assertDefined(template);
    const comment = template.format({
      issue: `issue${limit === 1 ? "" : "s"}`,
      limit,
      commenter,
    });

    return bot.octokit.issues.createComment({
      owner: repositoryOwner,
      repo: repositoryName,
      issue_number: number,
      body: comment,
    });
  }

  return claim(bot, commenter, number, repositoryOwner, repositoryName);
}

async function claim(
  bot: Bot,
  commenter: string,
  number: number,
  repositoryOwner: string,
  repositoryName: string,
) {
  const response = await bot.octokit.issues.addAssignees({
    owner: repositoryOwner,
    repo: repositoryName,
    issue_number: number,
    assignees: [commenter],
  });

  if (
    response.data.assignees !== undefined &&
    response.data.assignees !== null &&
    response.data.assignees.length > 0
  ) {
    return;
  }

  const error = "**ERROR:** Issue claiming failed (no assignee was added).";

  return bot.octokit.issues.createComment({
    owner: repositoryOwner,
    repo: repositoryName,
    issue_number: number,
    body: error,
  });
}

export const aliasPath = (commands: CommandAliases) => commands.assign.claim;
