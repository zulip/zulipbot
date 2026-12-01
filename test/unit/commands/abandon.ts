import { afterEach, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import nock from "nock";
import { partialMock } from "partial-mock";
import { makeBot as makeTestBot } from "../../../support/bot.ts";
import * as abandon from "../../../src/commands/abandon.ts";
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
    number: 69,
    assignees: [
      {
        login: "octocat",
      },
    ],
  },
});

void test("abandon: Reject if commenter isn't an assignee", async (t: TestContext) => {
  const bot = makeTestBot();
  const commenter = "octokitten";

  const error = "**ERROR:** You have not claimed this issue to work on yet.";
  const scope = nock("https://api.github.com")
    .post("/repos/zulip/zulipbot/issues/69/comments", { body: error })
    .reply(200, { body: error });

  const response = await abandon.run(bot, payload, commenter);

  t.assert.strictEqual(response.data.body, error);

  scope.done();
});

void test("abandon: Remove if commenter is assigned", async (t: TestContext) => {
  const bot = makeTestBot();
  const commenter = "octocat";

  const scope = nock("https://api.github.com")
    .delete("/repos/zulip/zulipbot/issues/69/assignees", {
      assignees: ["octocat"],
    })
    .reply(200, { assignees: [] });

  const response = await abandon.run(bot, payload, commenter);

  t.assert.ok("assignees" in response.data);
  t.assert.deepStrictEqual(response.data.assignees, []);

  scope.done();
});
