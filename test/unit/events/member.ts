import { afterEach, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { EmitterWebhookEvent } from "@octokit/webhooks";
import nock from "nock";
import { partialMock } from "partial-mock";
import { makeBot as makeTestBot } from "../../../support/bot.ts";
import * as member from "../../../src/events/member.ts";

afterEach(() => {
  const areAllMocksDone = nock.isDone();
  const pendingMocks = nock.pendingMocks();
  nock.cleanAll();

  assert.ok(
    areAllMocksDone,
    `Not all Nock interceptors were used: ${pendingMocks.join(", ")}`,
  );
});

const payload: EmitterWebhookEvent<"member">["payload"] = partialMock({
  action: "removed",
  repository: {
    name: "zulipbot",
    full_name: "zulip/zulipbot",
    owner: { login: "zulip" },
  },
  member: {
    login: "octokitten",
  },
});

void test("member: Ignore if payload action isn't added", async (t: TestContext) => {
  const bot = makeTestBot();
  const response = await member.run(bot, payload);

  t.assert.strictEqual(response, undefined);
});

const payload2: EmitterWebhookEvent<"member">["payload"] = partialMock({
  action: "added",
  repository: payload.repository,
  member: payload.member,
});

void test("member: Ignore if there aren't any claim command aliases", async (t: TestContext) => {
  const bot = makeTestBot();
  bot.cfg.issues.commands.assign.claim = [];
  const response = await member.run(bot, payload2);

  t.assert.strictEqual(response, undefined);
});

void test("member: Ignore if there aren't any recorded invites", async (t: TestContext) => {
  const bot = makeTestBot();
  bot.cfg.issues.commands.assign.claim = ["claim"];
  const response = await member.run(bot, payload2);

  t.assert.strictEqual(response, undefined);
});

void test("member: Assign successfully if invite was found", async (t: TestContext) => {
  const bot = makeTestBot();
  bot.invites.set("octokitten@zulip/zulipbot", 69);

  const scope = nock("https://api.github.com")
    .post("/repos/zulip/zulipbot/issues/69/assignees", {
      assignees: ["octokitten"],
    })
    .reply(200, { assignees: ["octokitten"] });

  const response = await member.run(bot, payload2);

  t.assert.ok(!bot.invites.has("octokitten@zulip/zulipbot"));
  t.assert.strictEqual(response, true);

  scope.done();
});

void test("member: Warn if issue assignment failed", async (t: TestContext) => {
  const bot = makeTestBot();
  bot.invites.set("octokitten@zulip/zulipbot", 69);

  const error = "**ERROR:** Issue claiming failed (no assignee was added).";

  const scope = nock("https://api.github.com")
    .post("/repos/zulip/zulipbot/issues/69/assignees", {
      assignees: ["octokitten"],
    })
    .reply(200, { assignees: [] })
    .post("/repos/zulip/zulipbot/issues/69/comments", { body: error })
    .reply(200);

  await member.run(bot, payload2);

  t.assert.ok(!bot.invites.has("octokitten@zulip/zulipbot"));

  scope.done();
});
