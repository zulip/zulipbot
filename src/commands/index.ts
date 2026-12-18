import type { EmitterWebhookEvent } from "@octokit/webhooks/types";
import type { Bot } from "../bot.ts";
import * as abandon from "./abandon.ts";
import * as add from "./add.ts";
import * as claim from "./claim.ts";
import * as remove from "./remove.ts";

export type CommandPayload = EmitterWebhookEvent<
  "issues" | "issue_comment"
>["payload"] & {
  action: "opened" | "created";
};

export type CommandAliases = Bot["config"]["issues"]["commands"];

const commands = [abandon, add, claim, remove];
export default commands;
