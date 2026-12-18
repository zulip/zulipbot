import { RequestError } from "@octokit/request-error";
import type { EmitterWebhookEvent } from "@octokit/webhooks";
import _ from "lodash";
import { assertDefined, assertPresent } from "ts-extras";
import type { Bot } from "../../bot.ts";
import Search from "../../structures/reference-search.ts";

export function isWip(bot: Bot, title: string) {
  return bot.config.pulls.status.wip?.test(title) ?? false;
}

export const addLabels = async function (
  bot: Bot,
  payload: EmitterWebhookEvent<
    "pull_request" | "pull_request_review"
  >["payload"],
) {
  const repositoryName = payload.repository.name;
  const repositoryOwner = payload.repository.owner.login;
  const number = payload.pull_request.number;
  const action = payload.action;

  const response = await bot.octokit.issues.listLabelsOnIssue({
    owner: repositoryOwner,
    repo: repositoryName,
    issue_number: number,
  });

  let labels = response.data.map((label) => label.name);
  const oldLabels = labels;
  const shouldAutoUpdate = bot.config.activity.pulls.autoUpdate;
  const sizeLabels = bot.config.pulls.status.size.labels;

  if (shouldAutoUpdate) {
    const author = payload.pull_request.user?.login;
    const reviewer = "review" in payload ? payload.review.user?.login : null;
    labels = review(bot, labels, action, author, reviewer);
  }

  if (sizeLabels && (action === "opened" || action === "synchronize")) {
    labels = await addSize(
      bot,
      payload.repository,
      sizeLabels,
      labels,
      payload.pull_request,
    );
  }

  if (!_.isEqual(oldLabels.toSorted(), labels.toSorted())) {
    await bot.octokit.issues.setLabels({
      owner: repositoryOwner,
      repo: repositoryName,
      issue_number: number,
      labels,
    });
  }
};

function review(
  bot: Bot,
  labels: string[],
  action: EmitterWebhookEvent<
    "pull_request" | "pull_request_review"
  >["payload"]["action"],
  author: string | undefined,
  reviewer: string | null | undefined,
) {
  const needsReviewLabel = bot.config.activity.pulls.needsReview.label;
  assertPresent(needsReviewLabel);
  const reviewedLabel = bot.config.activity.pulls.reviewed.label;
  assertPresent(reviewedLabel);
  const isNeedsReview = labels.includes(needsReviewLabel);
  const isReviewed = labels.includes(reviewedLabel);

  if (action === "opened" || action === "reopened") {
    labels.push(needsReviewLabel);
  } else if (action === "submitted" && isNeedsReview && reviewer !== author) {
    labels[labels.indexOf(needsReviewLabel)] = reviewedLabel;
  } else if (action === "synchronize" && isReviewed) {
    labels[labels.indexOf(reviewedLabel)] = needsReviewLabel;
  } else if (action === "closed" && isReviewed) {
    labels = labels.toSpliced(labels.indexOf(reviewedLabel), 1);
  } else if (action === "closed" && isNeedsReview) {
    labels = labels.toSpliced(labels.indexOf(needsReviewLabel), 1);
  }

  return labels;
}

async function addSize(
  bot: Bot,
  repo: EmitterWebhookEvent<
    "pull_request.opened" | "pull_request.synchronize"
  >["payload"]["repository"],
  sizeLabels: Map<string, number>,
  labels: string[],
  pull: EmitterWebhookEvent<
    "pull_request.opened" | "pull_request.synchronize"
  >["payload"]["pull_request"],
) {
  const smallestLabel = sizeLabels.keys().next().value;
  assertDefined(smallestLabel);

  let label = getSizeLabel(
    sizeLabels,
    (pull.additions ?? 0) + (pull.deletions ?? 0),
  );

  // Excluding files can only lower the count, so a pull request that is
  // already in the smallest category does not need its file list.
  const exclude = bot.cfg.pulls.status.size.exclude;
  if (label !== smallestLabel && exclude.length > 0) {
    const changes = await countChanges(bot, repo, pull, exclude);
    // Keep the current size label rather than guess from partial data.
    if (changes === null) return labels;
    label = getSizeLabel(sizeLabels, changes);
  }

  const pullLabels = labels.filter((l) => !sizeLabels.has(l));
  pullLabels.push(label);

  return pullLabels;
}

function getSizeLabel(sizeLabels: Map<string, number>, changes: number) {
  let label = sizeLabels.keys().next().value;
  assertDefined(label);

  for (const [name, size] of sizeLabels) {
    if (changes > size) label = name;
  }

  return label;
}

async function countChanges(
  bot: Bot,
  repo: EmitterWebhookEvent<
    "pull_request.opened" | "pull_request.synchronize"
  >["payload"]["repository"],
  pull: EmitterWebhookEvent<
    "pull_request.opened" | "pull_request.synchronize"
  >["payload"]["pull_request"],
  exclude: string[],
): Promise<number | null> {
  let files;
  try {
    files = await bot.octokit.paginate(bot.octokit.pulls.listFiles, {
      owner: repo.owner.login,
      repo: repo.name,
      pull_number: pull.number,
      per_page: 100,
    });
  } catch (error) {
    if (error instanceof RequestError) return null;
    throw error;
  }

  // GitHub lists at most 3000 files for a pull request.
  if (files.length < (pull.changed_files ?? 0)) return null;

  return _.sumBy(
    files.filter((file) =>
      exclude.every((prefix) => !file.filename.startsWith(prefix)),
    ),
    (file) => file.changes,
  );
}

export const assign = async function (
  bot: Bot,
  payload: EmitterWebhookEvent<"pull_request_review.submitted">["payload"],
) {
  const repositoryName = payload.repository.name;
  const repositoryOwner = payload.repository.owner.login;
  const reviewer = payload.sender.login;
  const number = payload.pull_request.number;

  await bot.octokit.issues.addAssignees({
    owner: repositoryOwner,
    repo: repositoryName,
    issue_number: number,
    assignees: [reviewer],
  });
};

export const update = async function (
  bot: Bot,
  pull: EmitterWebhookEvent<"pull_request.synchronize">["payload"]["pull_request"],
  repo: EmitterWebhookEvent<"pull_request">["payload"]["repository"],
) {
  const number = pull.number;
  const repositoryName = repo.name;
  const repositoryOwner = repo.owner.login;

  const warnings = new Map<string, () => Promise<boolean>>([
    [
      "mergeConflictWarning",
      async () => {
        const pullInfo = await bot.octokit.pulls.get({
          owner: repositoryOwner,
          repo: repositoryName,
          pull_number: number,
        });
        return pullInfo.data.mergeable ?? false;
      },
    ],
    [
      "fixCommitWarning",
      async () => {
        const references = new Search(bot, pull, repo);
        const bodyReferences = await references.getBody();
        const commitReferences = await references.getCommits();
        return bodyReferences.every((r) => commitReferences.includes(r));
      },
    ],
  ]);

  for (const [name, check] of warnings) {
    const template = bot.templates.get(name);
    assertDefined(template);
    const shouldDelete = await check();
    if (!shouldDelete) continue;

    const { label } = bot.config.pulls.status.mergeConflicts;

    if (label !== null) {
      try {
        await bot.octokit.issues.removeLabel({
          owner: repositoryOwner,
          repo: repositoryName,
          issue_number: number,
          name: label,
        });
      } catch {
        // although we could attempt to fetch labels of the pull request,
        // it's an extra API call, so we silently ignore the error instead.
      }
    }

    const comments = await template.getComments({
      issue_number: number,
      owner: repositoryOwner,
      repo: repositoryName,
    });

    if (comments.length === 0) continue;

    for (const comment of comments) {
      await bot.octokit.issues.deleteComment({
        owner: repositoryOwner,
        repo: repositoryName,
        comment_id: comment.id,
      });
    }
  }
};
