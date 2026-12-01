import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import type { EmitterWebhookEvent } from "@octokit/webhooks/types";
import nock from "nock";
import { partialMock } from "partial-mock";
import { assertDefined } from "ts-extras";
import { makeBot as makeTestBot } from "../../../../support/bot.ts";
import * as mergeConflict from "../../../../src/events/responses/merge-conflict.ts";

afterEach(() => {
  const areAllMocksDone = nock.isDone();
  const pendingMocks = nock.pendingMocks();
  nock.cleanAll();

  assert.ok(
    areAllMocksDone,
    `Not all Nock interceptors were used: ${pendingMocks.join(", ")}`,
  );
});

const repo: EmitterWebhookEvent<"push">["payload"]["repository"] = partialMock({
  name: "zulipbot",
  owner: { login: "zulip" },
});

void test("merge-conflict: Posts warning comment on mergeable=false PR", async () => {
  const bot = makeTestBot();
  bot.cfg.pulls.status.mergeConflicts.branch = "main";
  bot.cfg.pulls.status.mergeConflicts.comment = true;
  bot.cfg.pulls.status.mergeConflicts.label = null;
  bot.cfg.activity.inactive = "inactive";
  bot.cfg.auth.username = "zulipbot";

  const template = bot.templates.get("mergeConflictWarning");
  assertDefined(template);
  template.content = "warning {username} {branch}";
  bot.templates.set("mergeConflictWarning", template);

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/pulls")
    .reply(200, [{ number: 50 }])
    .get("/repos/zulip/zulipbot/pulls/50")
    .reply(200, { mergeable: false, user: { login: "alice" } })
    .get("/repos/zulip/zulipbot/issues/50/comments")
    .reply(200, [])
    .get("/repos/zulip/zulipbot/pulls/50/commits")
    .reply(200, [{ commit: { committer: { date: "2026-04-01T00:00:00Z" } } }])
    .get("/repos/zulip/zulipbot/issues/50/labels")
    .reply(200, [])
    .post("/repos/zulip/zulipbot/issues/50/comments", {
      body: "warning alice main",
    })
    .reply(201);

  await mergeConflict.run(bot, repo);

  scope.done();
});

void test("merge-conflict: Skips warning when inactive label is present", async () => {
  const bot = makeTestBot();
  bot.cfg.pulls.status.mergeConflicts.branch = "main";
  bot.cfg.pulls.status.mergeConflicts.comment = true;
  bot.cfg.pulls.status.mergeConflicts.label = null;
  bot.cfg.activity.inactive = "inactive";

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/pulls")
    .reply(200, [{ number: 51 }])
    .get("/repos/zulip/zulipbot/pulls/51")
    .reply(200, { mergeable: false, user: { login: "alice" } })
    .get("/repos/zulip/zulipbot/issues/51/comments")
    .reply(200, [])
    .get("/repos/zulip/zulipbot/pulls/51/commits")
    .reply(200, [])
    .get("/repos/zulip/zulipbot/issues/51/labels")
    .reply(200, [{ name: "inactive" }]);

  await mergeConflict.run(bot, repo);

  scope.done();
});
