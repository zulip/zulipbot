import { afterEach, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import nock from "nock";
import { partialMock } from "partial-mock";
import { makeBot as makeTestBot } from "../../../support/bot.ts";
import type { CommandPayload } from "../../../src/commands/index.ts";
import * as remove from "../../../src/commands/remove.ts";

afterEach(() => {
  const areAllMocksDone = nock.isDone();
  const pendingMocks = nock.pendingMocks();
  nock.cleanAll();

  assert.ok(
    areAllMocksDone,
    `Not all Nock interceptors were used: ${pendingMocks.join(", ")}`,
  );
});

const payload: CommandPayload = partialMock({
  repository: {
    owner: {
      login: "zulip",
    },
    name: "zulipbot",
  },
  issue: {
    pull_request: {},
    number: 69,
    labels: [{ name: "bug" }, { name: "help wanted" }],
    user: {
      login: "octocat",
    },
  },
});

void test("remove: Reject if self-labelling enabled with different commenter", async (t: TestContext) => {
  const bot = makeTestBot({
    labelError: "{labels} {labelList} {exist} {beState} {action} {type}.",
  });
  bot.cfg.issues.commands.label.self = true;
  const commenter = "octokitten";
  const args = '"bug"';

  const response = await remove.run(bot, payload, commenter, args);

  t.assert.strictEqual(response, undefined);
});

void test("remove: Reject if self-labelling users excludes commenter", async (t: TestContext) => {
  const bot = makeTestBot({
    labelError: "{labels} {labelList} {exist} {beState} {action} {type}.",
  });
  bot.cfg.issues.commands.label.self = {
    users: ["octocat"],
  };
  const commenter = "octokitten";
  const args = '"bug"';

  const response = await remove.run(bot, payload, commenter, args);

  t.assert.strictEqual(response, undefined);
});

void test("remove: Reject if invalid arguments were provided", async (t: TestContext) => {
  const bot = makeTestBot({
    labelError: "{labels} {labelList} {exist} {beState} {action} {type}.",
  });
  const commenter = "octocat";
  const args = "no arguments";

  const response = await remove.run(bot, payload, commenter, args);

  t.assert.strictEqual(response, undefined);
});

void test("remove: Remove appropriate labels", async () => {
  const bot = makeTestBot({
    labelError: "{labels} {labelList} {exist} {beState} {action} {type}.",
  });
  bot.cfg.issues.commands.label.self = false;
  const commenter = "octocat";
  const args = '"bug"';

  const scope = nock("https://api.github.com")
    .put("/repos/zulip/zulipbot/issues/69/labels", { labels: ["help wanted"] })
    .reply(200);

  await remove.run(bot, payload, commenter, args);

  scope.done();
});

void test("remove: Remove appropriate labels with single rejection message", async () => {
  const bot = makeTestBot({
    labelError: "{labels} {labelList} {exist} {beState} {action} {type}.",
  });
  const commenter = "octocat";
  const args = '"help wanted" "test"';
  const error = 'Label "test" does not exist was removed from pull request.';

  const scope = nock("https://api.github.com")
    .put("/repos/zulip/zulipbot/issues/69/labels", { labels: ["bug"] })
    .reply(200)
    .post("/repos/zulip/zulipbot/issues/69/comments", { body: error })
    .reply(200);

  await remove.run(bot, payload, commenter, args);

  scope.done();
});

const payload2: CommandPayload = partialMock({
  repository: payload.repository,
  issue: {
    pull_request: undefined,
    number: payload.issue.number,
    labels: payload.issue.labels,
    user: {
      login: "octocat",
    },
  },
});

void test("remove: Remove appropriate labels with multiple rejection message", async () => {
  const bot = makeTestBot({
    labelError: "{labels} {labelList} {exist} {beState} {action} {type}.",
  });
  const commenter = "octocat";
  const args = '"help wanted" "a" "b"';

  const error = 'Labels "a", "b" do not exist were removed from issue.';

  const scope = nock("https://api.github.com")
    .put("/repos/zulip/zulipbot/issues/69/labels", { labels: ["bug"] })
    .reply(200)
    .post("/repos/zulip/zulipbot/issues/69/comments", { body: error })
    .reply(200);

  await remove.run(bot, payload2, commenter, args);

  scope.done();
});
