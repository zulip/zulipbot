import { test } from "node:test";
import type { EmitterWebhookEvent } from "@octokit/webhooks/types";
import nock from "nock";
import { partialMock } from "partial-mock";
import { assertDefined } from "ts-extras";
import { bot } from "../../../../src/bot.ts";
import * as mergeConflict from "../../../../src/events/responses/merge-conflict.ts";

nock.disableNetConnect();

const repo: EmitterWebhookEvent<"push">["payload"]["repository"] = partialMock({
  name: "zulipbot",
  owner: { login: "zulip" },
});

void test("merge-conflict: Posts warning comment on mergeable=false PR", async () => {
  bot.config.pulls.status.mergeConflicts.branch = "main";
  bot.config.pulls.status.mergeConflicts.comment = true;
  bot.config.pulls.status.mergeConflicts.label = null;
  bot.config.activity.inactive = "inactive";
  bot.config.auth.username = "zulipbot";

  const template = bot.templates.get("mergeConflictWarning");
  assertDefined(template);
  template.content = "warning {username} {branch}";
  bot.templates.set("mergeConflictWarning", template);

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/pulls?per_page=100")
    .reply(200, [{ number: 50 }])
    .get("/repos/zulip/zulipbot/pulls/50")
    .reply(200, { mergeable: false, user: { login: "alice" }, labels: [] })
    .get("/repos/zulip/zulipbot/issues/50/comments?per_page=100")
    .reply(200, [])
    .get("/repos/zulip/zulipbot/pulls/50/commits?per_page=100")
    .reply(200, [{ commit: { committer: { date: "2026-04-01T00:00:00Z" } } }])
    .post("/repos/zulip/zulipbot/issues/50/comments", {
      body: "warning alice main",
    })
    .reply(201);

  await mergeConflict.run(bot, repo);

  scope.done();
});

void test("merge-conflict: Skips warning when inactive label is present", async () => {
  bot.config.pulls.status.mergeConflicts.branch = "main";
  bot.config.pulls.status.mergeConflicts.comment = true;
  bot.config.pulls.status.mergeConflicts.label = null;
  bot.config.activity.inactive = "inactive";

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/pulls?per_page=100")
    .reply(200, [{ number: 51 }])
    .get("/repos/zulip/zulipbot/pulls/51")
    .reply(200, {
      mergeable: false,
      user: { login: "alice" },
      labels: [{ name: "inactive" }],
    });

  await mergeConflict.run(bot, repo);

  scope.done();
});

void test("merge-conflict: Skips warning when one was already posted", async () => {
  bot.config.pulls.status.mergeConflicts.branch = "main";
  bot.config.pulls.status.mergeConflicts.comment = true;
  bot.config.pulls.status.mergeConflicts.label = null;
  bot.config.activity.inactive = "inactive";
  bot.config.auth.username = "zulipbot";

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/pulls?per_page=100")
    .reply(200, [{ number: 52 }])
    .get("/repos/zulip/zulipbot/pulls/52")
    .reply(200, { mergeable: false, user: { login: "alice" }, labels: [] })
    .get("/repos/zulip/zulipbot/issues/52/comments?per_page=100")
    .reply(200, [
      {
        id: 560,
        created_at: "2026-04-02T00:00:00Z",
        user: { login: "zulipbot" },
        body: "warning alice main\n<!-- mergeConflictWarning -->",
      },
    ])
    .get("/repos/zulip/zulipbot/pulls/52/commits?per_page=100")
    .reply(200, [{ commit: { committer: { date: "2026-04-01T00:00:00Z" } } }]);

  await mergeConflict.run(bot, repo);

  scope.done();
});

void test("merge-conflict: Adds conflict label when missing", async () => {
  bot.config.pulls.status.mergeConflicts.branch = "main";
  bot.config.pulls.status.mergeConflicts.comment = false;
  bot.config.pulls.status.mergeConflicts.label = "has conflicts";
  bot.config.activity.inactive = "inactive";

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/pulls?per_page=100")
    .reply(200, [{ number: 53 }])
    .get("/repos/zulip/zulipbot/pulls/53")
    .reply(200, {
      mergeable: false,
      user: { login: "alice" },
      labels: [{ name: "size: S" }],
    })
    .get("/repos/zulip/zulipbot/issues/53/comments?per_page=100")
    .reply(200, [])
    .get("/repos/zulip/zulipbot/pulls/53/commits?per_page=100")
    .reply(200, [])
    .post("/repos/zulip/zulipbot/issues/53/labels", {
      labels: ["has conflicts"],
    })
    .reply(200);

  await mergeConflict.run(bot, repo);

  scope.done();
});

void test("merge-conflict: Doesn't re-add conflict label already present", async () => {
  bot.config.pulls.status.mergeConflicts.branch = "main";
  bot.config.pulls.status.mergeConflicts.comment = false;
  bot.config.pulls.status.mergeConflicts.label = "has conflicts";
  bot.config.activity.inactive = "inactive";

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/pulls?per_page=100")
    .reply(200, [{ number: 54 }])
    .get("/repos/zulip/zulipbot/pulls/54")
    .reply(200, {
      mergeable: false,
      user: { login: "alice" },
      labels: [{ name: "has conflicts" }],
    })
    .get("/repos/zulip/zulipbot/issues/54/comments?per_page=100")
    .reply(200, [])
    .get("/repos/zulip/zulipbot/pulls/54/commits?per_page=100")
    .reply(200, []);

  await mergeConflict.run(bot, repo);

  scope.done();
});
