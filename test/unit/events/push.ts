import events from "node:events";
import timers from "node:timers";
import { afterEach, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { EmitterWebhookEvent } from "@octokit/webhooks";
import nock from "nock";
import { partialMock } from "partial-mock";
import { makeBot as makeTestBot } from "../../../support/bot.ts";
import * as push from "../../../src/events/push.ts";

afterEach(() => {
  const areAllMocksDone = nock.isDone();
  const pendingMocks = nock.pendingMocks();
  nock.cleanAll();

  assert.ok(
    areAllMocksDone,
    `Not all Nock interceptors were used: ${pendingMocks.join(", ")}`,
  );
});

const payload: EmitterWebhookEvent<"push">["payload"] = partialMock({
  ref: "refs/heads/branch",
  repository: {
    owner: {
      login: "zulip",
    },
    name: "zulipbot",
  },
});

void test("push: Ignore if non-main branch was pushed", (t: TestContext) => {
  const bot = makeTestBot();
  const response = push.run(bot, payload);

  t.assert.strictEqual(response, undefined);
});

const mainPayload: EmitterWebhookEvent<"push">["payload"] = partialMock({
  ref: "refs/heads/main",
  repository: payload.repository,
});

void test("push: Ignore if there was no merge conflict configuration", (t: TestContext) => {
  const bot = makeTestBot();
  bot.cfg.pulls.status.mergeConflicts.comment = false;
  bot.cfg.pulls.status.mergeConflicts.label = null;
  const response = push.run(bot, mainPayload);

  t.assert.strictEqual(response, undefined);
});

void test("push: Trigger events if main branch was pushed", async (t: TestContext) => {
  const bot = makeTestBot();
  bot.cfg.eventsDelay = 0;
  bot.cfg.pulls.status.mergeConflicts.comment = true;
  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/pulls")
    .reply(200, []);

  const response = push.run(bot, mainPayload);
  await Promise.race([
    events.once(scope, "replied"),
    timers.promises.setTimeout(1000, undefined, { ref: false }),
  ]);

  scope.done();

  t.assert.strictEqual(response?.constructor.name, "Timeout");
});
