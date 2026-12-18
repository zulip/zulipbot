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
      const repositoryName = repo.name;
      assertPresent(repo.owner);
      const repositoryOwner = repo.owner.login;

      for await (const response of bot.octokit.paginate.iterator(
        bot.octokit.pulls.list,
        {
          owner: repositoryOwner,
          repo: repositoryName,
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
  const repositoryName = repo.name;
  assertPresent(repo.owner);
  const repositoryOwner = repo.owner.login;
  const { branch, label, comment } = bot.config.pulls.status.mergeConflicts;

  const pull = await bot.octokit.pulls.get({
    owner: repositoryOwner,
    repo: repositoryName,
    pull_number: number,
  });

  // Use a strict false check; unknown merge conflict statuses return null
  if (pull.data.mergeable !== false) return;

  const username = pull.data.user.login;

  const template = bot.templates.get("mergeConflictWarning");
  assertDefined(template);
  const warning = template.format({
    username,
    branch,
    repositoryOwner,
    repositoryName,
  });

  const warnings = await template.getComments({
    owner: repositoryOwner,
    repo: repositoryName,
    issue_number: number,
  });

  let lastCommitTime: string | undefined;
  for await (const response of bot.octokit.paginate.iterator(
    bot.octokit.pulls.listCommits,
    {
      owner: repositoryOwner,
      repo: repositoryName,
      pull_number: number,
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

  const labels = await bot.octokit.issues.listLabelsOnIssue({
    owner: repositoryOwner,
    repo: repositoryName,
    issue_number: number,
  });
  const isInactive = labels.data.some(
    (l) => l.name === bot.config.activity.inactive,
  );

  if (isInactive) return;

  if (!hasWarnComment && comment) {
    await bot.octokit.issues.createComment({
      owner: repositoryOwner,
      repo: repositoryName,
      issue_number: number,
      body: warning,
    });
  }

  if (label !== null && labels.data.every((l) => l.name !== label)) {
    await bot.octokit.issues.addLabels({
      owner: repositoryOwner,
      repo: repositoryName,
      issue_number: number,
      labels: [label],
    });
  }
}
