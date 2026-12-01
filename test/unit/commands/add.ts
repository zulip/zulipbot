import { afterEach, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import nock from "nock";
import { partialMock } from "partial-mock";
import { makeBot as makeTestBot } from "../../../support/bot.ts";
import * as add from "../../../src/commands/add.ts";
import type { CommandPayload } from "../../../src/commands/index.ts";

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
    pull_request: undefined,
    number: 69,
    labels: [{ name: "test" }, { name: "test2" }],
    user: {
      login: "octocat",
    },
  },
});

const repoLabels = [{ name: "test" }, { name: "test2" }, { name: "bug" }];

void test("add: Reject if self-labelling enabled with different commenter", async (t: TestContext) => {
  const bot = makeTestBot({
    labelError: "{labels} {labelList} {exist} {beState} {action} {type}.",
  });
  bot.cfg.issues.commands.label.self = true;
  const commenter = "octokitten";
  const args = '"bug"';

  const response = await add.run(bot, payload, commenter, args);

  t.assert.strictEqual(response, undefined);
});

void test("add: Reject if self-labelling users excludes commenter", async (t: TestContext) => {
  const bot = makeTestBot({
    labelError: "{labels} {labelList} {exist} {beState} {action} {type}.",
  });
  bot.cfg.issues.commands.label.self = {
    users: ["octocat"],
  };
  const commenter = "octokitten";
  const args = '"bug"';

  const response = await add.run(bot, payload, commenter, args);

  t.assert.strictEqual(response, undefined);
});

void test("add: Reject if invalid arguments were provided", async (t: TestContext) => {
  const bot = makeTestBot({
    labelError: "{labels} {labelList} {exist} {beState} {action} {type}.",
  });
  const commenter = "octocat";
  const args = "no arguments";

  const response = await add.run(bot, payload, commenter, args);

  t.assert.strictEqual(response, undefined);
});

void test("add: Add appropriate labels", async () => {
  const bot = makeTestBot({
    labelError: "{labels} {labelList} {exist} {beState} {action} {type}.",
  });
  bot.cfg.issues.commands.label.self = false;
  const commenter = "octocat";
  const args = '"bug"';

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/labels")
    .reply(200, repoLabels)
    .post("/repos/zulip/zulipbot/issues/69/labels", { labels: ["bug"] })
    .reply(200);

  await add.run(bot, payload, commenter, args);

  scope.done();
});

const payload2: CommandPayload = partialMock({
  repository: payload.repository,
  issue: {
    pull_request: {},
    number: payload.issue.number,
    labels: payload.issue.labels,
    user: { login: "octocat" },
  },
});

void test("add: Add appropriate label and reject label not in repository", async () => {
  const bot = makeTestBot({
    labelError: "{labels} {labelList} {exist} {beState} {action} {type}.",
  });
  const commenter = "octocat";
  const args = '"bug" "invalid"';
  const error = 'Label "invalid" does not exist was added to pull request.';

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/labels")
    .reply(200, repoLabels)
    .post("/repos/zulip/zulipbot/issues/69/labels", { labels: ["bug"] })
    .reply(200)
    .post("/repos/zulip/zulipbot/issues/69/comments", { body: error })
    .reply(200);

  await add.run(bot, payload2, commenter, args);

  scope.done();
});

void test("add: Add appropriate labels and reject labels not in repository", async () => {
  const bot = makeTestBot({
    labelError: "{labels} {labelList} {exist} {beState} {action} {type}.",
  });
  const commenter = "octocat";
  const args = '"bug" "a" "b"';
  const error = 'Labels "a", "b" do not exist were added to issue.';

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/labels")
    .reply(200, repoLabels)
    .post("/repos/zulip/zulipbot/issues/69/labels", { labels: ["bug"] })
    .reply(200)
    .post("/repos/zulip/zulipbot/issues/69/comments", { body: error })
    .reply(200);

  await add.run(bot, payload, commenter, args);

  scope.done();
});

void test("add: Add appropriate labels and reject already added label", async () => {
  const bot = makeTestBot({
    labelError: "{labels} {labelList} {exist} {beState} {action} {type}.",
  });
  const commenter = "octocat";
  const args = '"bug" "test"';
  const error = 'Label "test" already exists was added to pull request.';

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/labels")
    .reply(200, repoLabels)
    .post("/repos/zulip/zulipbot/issues/69/labels", { labels: ["bug"] })
    .reply(200)
    .post("/repos/zulip/zulipbot/issues/69/comments", { body: error })
    .reply(200);

  await add.run(bot, payload2, commenter, args);

  scope.done();
});

void test("add: Add appropriate labels and reject already added labels", async () => {
  const bot = makeTestBot({
    labelError: "{labels} {labelList} {exist} {beState} {action} {type}.",
  });
  const commenter = "octocat";
  const args = '"test" "test2"';
  const error = 'Labels "test", "test2" already exist were added to issue.';

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/labels")
    .reply(200, repoLabels)
    .post("/repos/zulip/zulipbot/issues/69/comments", { body: error })
    .reply(200);

  await add.run(bot, payload, commenter, args);

  scope.done();
});
