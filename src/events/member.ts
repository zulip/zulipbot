import type { RestEndpointMethodTypes } from "@octokit/rest";
import type { EmitterWebhookEvent } from "@octokit/webhooks/types";
import { assertPresent } from "ts-extras";
import type { Bot } from "../bot.ts";

export const run = async function (
  bot: Bot,
  payload: EmitterWebhookEvent<"member">["payload"],
): Promise<
  | RestEndpointMethodTypes["issues"]["createComment"]["response"]
  | true
  | undefined
> {
  const isClaimEnabled = bot.config.issues.commands.assign.claim.length > 0;

  if (!isClaimEnabled || payload.action !== "added") return;

  assertPresent(payload.member);
  const member = payload.member.login;
  const repositoryFullName = payload.repository.full_name;
  const repositoryOwner = payload.repository.owner.login;
  const repositoryName = payload.repository.name;

  const invite = bot.invites.get(`${member}@${repositoryFullName}`);

  if (invite === undefined) return;

  const response = await bot.octokit.issues.addAssignees({
    owner: repositoryOwner,
    repo: repositoryName,
    issue_number: invite,
    assignees: [member],
  });

  bot.invites.delete(`${member}@${repositoryFullName}`);

  if (
    response.data.assignees !== undefined &&
    response.data.assignees !== null &&
    response.data.assignees.length > 0
  ) {
    return true;
  }

  const error = "**ERROR:** Issue claiming failed (no assignee was added).";
  return bot.octokit.issues.createComment({
    owner: repositoryOwner,
    repo: repositoryName,
    issue_number: invite,
    body: error,
  });
};
