import type { RestEndpointMethodTypes } from "@octokit/rest";
import type { EmitterWebhookEvent } from "@octokit/webhooks/types";
import { assertDefined } from "ts-extras";
import type { Bot } from "../../bot.ts";

const referenced: string[] = [];

export const run = async function (
  bot: Bot,
  issue:
    | RestEndpointMethodTypes["issues"]["get"]["response"]["data"]
    | EmitterWebhookEvent<
        "issues.labeled" | "issues.unlabeled"
      >["payload"]["issue"],
  repo: EmitterWebhookEvent<"issues" | "pull_request">["payload"]["repository"],
  label: NonNullable<
    EmitterWebhookEvent<
      "issues.labeled" | "pull_request.labeled"
    >["payload"]["label"]
  >,
) {
  const areaLabel = label.name;
  const number = issue.number;
  const repositoryName = repo.name;
  const repositoryOwner = repo.owner.login;
  assertDefined(issue.labels);
  const issueLabels = issue.labels.map((l) =>
    typeof l === "string" ? l : l.name,
  );
  const areaLabels = bot.config.issues.area.labels;

  if (areaLabels && !areaLabels.has(areaLabel)) return;

  const issueAreaLabels = issueLabels
    .filter((l) => l !== undefined)
    .filter((l) => areaLabels?.has(l));
  const labelTeams = issueAreaLabels.map((l) => areaLabels!.get(l)!);

  // Create unique array of teams (labels can point to same team)
  const uniqueTeams = [...new Set(labelTeams)].toSorted();

  const areaTeams = `@${repositoryOwner}/${uniqueTeams.join(`, @${repositoryOwner}/`)}`;
  const references = issueAreaLabels.join('", "');

  const payload = issue.pull_request ? "pull request" : "issue";
  const labelSize = labelTeams.length === 1 ? "label" : "labels";
  const template = bot.templates.get("areaLabelAddition");
  assertDefined(template);

  const comment = template.format({
    teams: areaTeams,
    refs: `"${references}"`,
    labels: labelSize,
    payload,
  });

  const comments = await template.getComments({
    owner: repositoryOwner,
    repo: repositoryName,
    issue_number: number,
  });

  const tag = `${repositoryOwner}/${repositoryName}#${number}`;

  if (comments[0] !== undefined) {
    const id = comments[0].id;
    if (issueAreaLabels.length > 0) {
      await bot.octokit.issues.updateComment({
        owner: repositoryOwner,
        repo: repositoryName,
        comment_id: id,
        body: comment,
      });
    } else {
      await bot.octokit.issues.deleteComment({
        owner: repositoryOwner,
        repo: repositoryName,
        comment_id: id,
      });
    }
  } else if (!referenced.includes(tag) && issueAreaLabels.length > 0) {
    await bot.octokit.issues.createComment({
      owner: repositoryOwner,
      repo: repositoryName,
      issue_number: number,
      body: comment,
    });

    // Ignore labels added in bulk
    referenced.push(tag);
    setTimeout(() => {
      referenced.splice(referenced.indexOf(tag), 1);
    }, 1000);
  }
};
