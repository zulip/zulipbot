import fs from "node:fs";
import process from "node:process";
import { Webhooks, createNodeMiddleware } from "@octokit/webhooks";
import express from "express";
import { assertDefined, safeCastTo } from "ts-extras";
import { bot } from "./bot.ts";
import * as events from "./events/index.ts";
import { formatWebhookError } from "./webhook-error.ts";

const app = express();
const port = process.env["PORT"] ?? 8080;

app.listen(port, () => {
  console.log(`Website is running on http://localhost:${port}`);
});

app.get("/", (_request, response) => {
  response.redirect("https://github.com/zulip/zulipbot");
});

assertDefined(bot.config.auth.webhookSecret);
const webhooks = new Webhooks({ secret: bot.config.auth.webhookSecret });
webhooks.onAny(async (event) => {
  if (
    !("repository" in event.payload) ||
    event.payload.repository === null ||
    !bot.config.activity.check.repositories.includes(
      event.payload.repository.full_name,
    )
  ) {
    return;
  }

  // eslint-disable-next-line @typescript-eslint/switch-exhaustiveness-check
  switch (event.name) {
    case "issues":
    case "issue_comment": {
      await events.issue.run(bot, event.payload);
      break;
    }

    case "member": {
      await events.member.run(bot, event.payload);
      break;
    }

    case "pull_request":
    case "pull_request_review": {
      await events.pull.run(bot, event.payload);
      break;
    }

    case "push": {
      events.push.run(bot, event.payload);
      break;
    }

    // no default
  }
});

webhooks.onError((error) => {
  console.log(formatWebhookError(error));
});

app.use("/github", createNodeMiddleware(webhooks, { path: "/" }));

process.on("unhandledRejection", (error) => {
  console.log(
    `Unhandled promise rejection:\n${error instanceof Error ? error.stack : String(error)}`,
  );
});

if (bot.config.activity.check.interval !== null) {
  setInterval(() => {
    void events.activity.run(bot);
  }, bot.config.activity.check.interval * 3_600_000);
}

for (const key of ["oAuthToken", "webhookSecret"] as const) {
  const value = bot.config.auth[key];

  if (typeof value === "string") {
    console.log(`Using environment variable value for \`${key}\`...`);
    continue;
  }

  try {
    const secretsPath = new URL("../config/secrets.json", import.meta.url);
    console.log(`Using value from \`${secretsPath.href}\` for \`${key}\`...`);
    const secrets: unknown = JSON.parse(fs.readFileSync(secretsPath, "utf8"));
    let secret;
    if (
      typeof secrets !== "object" ||
      secrets === null ||
      typeof (secret = safeCastTo<{
        oAuthToken?: string;
        webhookSecret?: string;
      }>(secrets)[key]) !== "string"
    ) {
      throw new TypeError(`Expected string for \`${key}\``);
    }

    bot.config.auth[key] = secret;
  } catch {
    console.log(`\`${key}\` value was not set. Please fix your configuration.`);
    process.exit(1);
  }
}

const response = await bot.octokit.users.getAuthenticated();
bot.config.auth.username = response.data.login;
