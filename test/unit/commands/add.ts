import { test, type TestContext } from "node:test";
import nock from "nock";
import { partialMock } from "partial-mock";
import { assertDefined } from "ts-extras";
import { bot } from "../../../src/bot.ts";
import * as add from "../../../src/commands/add.ts";
import type { CommandPayload } from "../../../src/commands/index.ts";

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

const repositoryLabels = [{ name: "test" }, { name: "test2" }, { name: "bug" }];

const template = bot.templates.get("labelError");
assertDefined(template);
template.content = "{labels} {labelList} {exist} {beState} {action} {type}.";
bot.templates.set("labelError", template);

// The example configuration enables this. Most tests here do not need it.
bot.config.issues.commands.label.membersOnly = false;

void test("add: Reject if self-labelling enabled with different commenter", async (t: TestContext) => {
  bot.config.issues.commands.label.self = true;
  const commenter = "octokitten";
  const args = '"bug"';

  const response = await add.run(bot, payload, commenter, args);

  t.assert.strictEqual(response, undefined);
});

void test("add: Reject if self-labelling users excludes commenter", async (t: TestContext) => {
  bot.config.issues.commands.label.self = {
    users: ["octocat"],
  };
  const commenter = "octokitten";
  const args = '"bug"';

  const response = await add.run(bot, payload, commenter, args);

  t.assert.strictEqual(response, undefined);
});

void test("add: Reject if invalid arguments were provided", async (t: TestContext) => {
  const commenter = "octocat";
  const args = "no arguments";

  const response = await add.run(bot, payload, commenter, args);

  t.assert.strictEqual(response, undefined);
});

void test("add: Add appropriate labels", async () => {
  bot.config.issues.commands.label.self = false;
  const commenter = "octocat";
  const args = '"bug"';

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/labels")
    .reply(200, repositoryLabels)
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
  const commenter = "octocat";
  const args = '"bug" "invalid"';
  const error = 'Label "invalid" does not exist was added to pull request.';

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/labels")
    .reply(200, repositoryLabels)
    .post("/repos/zulip/zulipbot/issues/69/labels", { labels: ["bug"] })
    .reply(200)
    .post("/repos/zulip/zulipbot/issues/69/comments", { body: error })
    .reply(200);

  await add.run(bot, payload2, commenter, args);

  scope.done();
});

void test("add: Add appropriate labels and reject labels not in repository", async () => {
  const commenter = "octocat";
  const args = '"bug" "a" "b"';
  const error = 'Labels "a", "b" do not exist were added to issue.';

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/labels")
    .reply(200, repositoryLabels)
    .post("/repos/zulip/zulipbot/issues/69/labels", { labels: ["bug"] })
    .reply(200)
    .post("/repos/zulip/zulipbot/issues/69/comments", { body: error })
    .reply(200);

  await add.run(bot, payload, commenter, args);

  scope.done();
});

void test("add: Add appropriate labels and reject already added label", async () => {
  const commenter = "octocat";
  const args = '"bug" "test"';
  const error = 'Label "test" already exists was added to pull request.';

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/labels")
    .reply(200, repositoryLabels)
    .post("/repos/zulip/zulipbot/issues/69/labels", { labels: ["bug"] })
    .reply(200)
    .post("/repos/zulip/zulipbot/issues/69/comments", { body: error })
    .reply(200);

  await add.run(bot, payload2, commenter, args);

  scope.done();
});

void test("add: Add appropriate labels and reject already added labels", async () => {
  const commenter = "octocat";
  const args = '"test" "test2"';
  const error = 'Labels "test", "test2" already exist were added to issue.';

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/labels")
    .reply(200, repositoryLabels)
    .post("/repos/zulip/zulipbot/issues/69/comments", { body: error })
    .reply(200);

  await add.run(bot, payload, commenter, args);

  scope.done();
});

void test("add: Reject a non-member, also on their own issue", async (t: TestContext) => {
  bot.config.issues.commands.label.membersOnly = true;
  t.after(() => {
    bot.config.issues.commands.label.membersOnly = false;
  });
  const commenter = "octocat";
  const args = '"help wanted"';

  const scope = nock("https://api.github.com")
    .get("/orgs/zulip/members/octocat")
    .reply(404);

  const response = await add.run(bot, payload, commenter, args);

  t.assert.strictEqual(response, undefined);
  scope.done();
});

void test("add: Add labels for a member", async (t: TestContext) => {
  bot.config.issues.commands.label.membersOnly = true;
  t.after(() => {
    bot.config.issues.commands.label.membersOnly = false;
  });
  const commenter = "octocat";
  const args = '"bug"';

  const scope = nock("https://api.github.com")
    .get("/orgs/zulip/members/octocat")
    .reply(204)
    .get("/repos/zulip/zulipbot/labels")
    .reply(200, repositoryLabels)
    .post("/repos/zulip/zulipbot/issues/69/labels", { labels: ["bug"] })
    .reply(200);

  await add.run(bot, payload, commenter, args);

  scope.done();
});
