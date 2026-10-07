import events from "node:events";
import timers from "node:timers";
import { test, type TestContext } from "node:test";
import type { EmitterWebhookEvent } from "@octokit/webhooks";
import nock from "nock";
import { partialMock } from "partial-mock";
import { bot } from "../../../src/bot.ts";
import * as push from "../../../src/events/push.ts";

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
  const response = push.run(bot, payload);

  t.assert.strictEqual(response, undefined);
});

const mainPayload: EmitterWebhookEvent<"push">["payload"] = partialMock({
  ref: "refs/heads/main",
  repository: payload.repository,
});

void test("push: Ignore if there was no merge conflict configuration", (t: TestContext) => {
  bot.config.pulls.status.mergeConflicts.comment = false;
  bot.config.pulls.status.mergeConflicts.label = null;
  const response = push.run(bot, mainPayload);

  t.assert.strictEqual(response, undefined);
});

void test("push: Trigger events if main branch was pushed", async (t: TestContext) => {
  bot.config.eventsDelay = 0;
  bot.config.pulls.status.mergeConflicts.comment = true;
  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/pulls?per_page=100")
    .reply(200, []);

  const response = push.run(bot, mainPayload);
  await Promise.race([
    events.once(scope, "replied"),
    timers.promises.setTimeout(1000, undefined, { ref: false }),
  ]);

  scope.done();

  t.assert.strictEqual(response?.constructor.name, "Timeout");
});
