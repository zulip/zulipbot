import type { EmitterWebhookEvent } from "@octokit/webhooks/types";
import { assertDefined, assertPresent } from "ts-extras";
import type { Bot } from "../../bot.ts";

let isSweepInProgress = false;
let wasSweepRequested = false;

export const run = async function (
  bot: Bot,
  repo: EmitterWebhookEvent<"push">["payload"]["repository"],
) {
  if (isSweepInProgress) {
    wasSweepRequested = true;
    return;
  }

  isSweepInProgress = true;
  try {
    do {
      wasSweepRequested = false;
      const repoName = repo.name;
      assertPresent(repo.owner);
      const repoOwner = repo.owner.login;

      for await (const response of bot.octokit.paginate.iterator(
        bot.octokit.pulls.list,
        {
          owner: repoOwner,
          repo: repoName,
          per_page: 100,
        },
      )) {
        for (const pull of response.data) {
          await check(bot, pull.number, repo);
        }
      }
    } while (wasSweepRequested);
  } finally {
    isSweepInProgress = false;
  }
};

async function check(
  bot: Bot,
  number: number,
  repo: EmitterWebhookEvent<"push">["payload"]["repository"],
) {
  const repoName = repo.name;
  assertPresent(repo.owner);
  const repoOwner = repo.owner.login;
  const { branch, label, comment } = bot.cfg.pulls.status.mergeConflicts;

  const pull = await bot.octokit.pulls.get({
    owner: repoOwner,
    repo: repoName,
    pull_number: number,
  });

  // Use a strict false check; unknown merge conflict statuses return null
  if (pull.data.mergeable !== false) return;

  // Labels are already included in the pull request response, so check them
  // here (before any further API calls) instead of fetching them again.
  const isInactive = pull.data.labels.some(
    (l) => l.name === bot.cfg.activity.inactive,
  );

  if (isInactive) return;

  const username = pull.data.user.login;

  const template = bot.templates.get("mergeConflictWarning");
  assertDefined(template);
  const warning = template.format({
    username,
    branch,
    repoOwner,
    repoName,
  });

  const warnings = await template.getComments({
    owner: repoOwner,
    repo: repoName,
    issue_number: number,
  });

  let lastCommitTime: string | undefined;
  for await (const response of bot.octokit.paginate.iterator(
    bot.octokit.pulls.listCommits,
    {
      owner: repoOwner,
      repo: repoName,
      pull_number: number,
      per_page: 100,
    },
  )) {
    const last = response.data.at(-1);
    if (last) lastCommitTime = last.commit.committer?.date ?? lastCommitTime;
  }

  const hasWarnComment = warnings.some(
    (c) =>
      lastCommitTime === undefined ||
      Date.parse(lastCommitTime) < Date.parse(c.created_at),
  );

  if (!hasWarnComment && comment) {
    await bot.octokit.issues.createComment({
      owner: repoOwner,
      repo: repoName,
      issue_number: number,
      body: warning,
    });
  }

  if (label !== null && labels.data.every((l) => l.name !== label)) {
    await bot.octokit.issues.addLabels({
      owner: repoOwner,
      repo: repoName,
      issue_number: number,
      labels: [label],
    });
  }
}
