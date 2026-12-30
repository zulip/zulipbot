import { test } from "node:test";
import type { EmitterWebhookEvent } from "@octokit/webhooks";
import nock from "nock";
import { partialMock } from "partial-mock";
import { bot } from "../../../src/bot.ts";
import * as pull from "../../../src/events/pull.ts";

const payload: EmitterWebhookEvent<
  "pull_request" | "pull_request_review"
>["payload"] = partialMock({
  action: "opened",
  pull_request: {
    number: 69,
    title: "Fix all the bugs",
    user: { login: "octocat" },
    body: null,
    additions: 0,
    deletions: 0,
  },

  repository: {
    owner: { login: "zulip" },
    name: "zulipbot",
  },
});

void test("pull: Ignore empty body", async () => {
  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/issues/69/labels")
    .reply(200, [{ name: "enhancement" }])
    .put("/repos/zulip/zulipbot/issues/69/labels", {
      labels: ["enhancement", "size: XS"],
    })
    .reply(200)
    .get("/repos/zulip/zulipbot/pulls/69/commits")
    .reply(200, [{ commit: { message: "Fix all the bugs" } }])
    .get("/repos/zulip/zulipbot/issues/69/comments?per_page=100")
    .reply(200, []);
  await pull.run(bot, payload);

  scope.done();
});

void test('pull: Single missing reference uses "it" pronoun', async () => {
  const referencePayload: EmitterWebhookEvent<
    "pull_request" | "pull_request_review"
  >["payload"] = partialMock({
    action: "opened",
    pull_request: {
      number: 71,
      title: "Fix bug",
      user: { login: "octocat" },
      body: "Fixes #42",
      additions: 0,
      deletions: 0,
    },

    repository: {
      owner: { login: "zulip" },
      name: "zulipbot",
    },
  });

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/issues/71/labels")
    .reply(200, [{ name: "size: XS" }])
    .get("/repos/zulip/zulipbot/issues/42")
    .reply(200, { pull_request: false, state: "open" })
    .get("/repos/zulip/zulipbot/pulls/71/commits")
    .reply(200, [{ commit: { message: "Unrelated commit" } }])
    .get("/repos/zulip/zulipbot/issues/71/comments?per_page=100")
    .reply(200, [])
    .post(
      "/repos/zulip/zulipbot/issues/71/comments",
      (body: { body: string }) =>
        body.body.includes("have not referenced it in your commit"),
    )
    .reply(201);
  await pull.run(bot, referencePayload);

  scope.done();
});

void test('pull: Multiple missing references use "them" pronoun', async () => {
  const referencePayload: EmitterWebhookEvent<
    "pull_request" | "pull_request_review"
  >["payload"] = partialMock({
    action: "opened",
    pull_request: {
      number: 72,
      title: "Fix bugs",
      user: { login: "octocat" },
      body: "Fixes #42, fixes #43",
      additions: 0,
      deletions: 0,
    },

    repository: {
      owner: { login: "zulip" },
      name: "zulipbot",
    },
  });

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/issues/72/labels")
    .reply(200, [{ name: "size: XS" }])
    .get("/repos/zulip/zulipbot/issues/42")
    .reply(200, { pull_request: false, state: "open" })
    .get("/repos/zulip/zulipbot/issues/43")
    .reply(200, { pull_request: false, state: "open" })
    .get("/repos/zulip/zulipbot/pulls/72/commits")
    .reply(200, [{ commit: { message: "Unrelated commit" } }])
    .get("/repos/zulip/zulipbot/issues/72/comments?per_page=100")
    .reply(200, [])
    .post(
      "/repos/zulip/zulipbot/issues/72/comments",
      (body: { body: string }) =>
        body.body.includes("have not referenced them in your commit"),
    )
    .reply(201);
  await pull.run(bot, referencePayload);

  scope.done();
});

void test("pull: Size label reflects additions + deletions from payload", async () => {
  const bigPayload: EmitterWebhookEvent<
    "pull_request" | "pull_request_review"
  >["payload"] = partialMock({
    action: "opened",
    pull_request: {
      number: 70,
      title: "Big refactor",
      user: { login: "octocat" },
      body: null,
      // additions alone would map to "size: M" (>25); with deletions it's "size: L" (>50)
      additions: 30,
      deletions: 40,
    },

    repository: {
      owner: { login: "zulip" },
      name: "zulipbot",
    },
  });

  const scope = nock("https://api.github.com")
    .get("/repos/zulip/zulipbot/issues/70/labels")
    .reply(200, [])
    .put("/repos/zulip/zulipbot/issues/70/labels", {
      labels: ["size: L"],
    })
    .reply(200)
    .get("/repos/zulip/zulipbot/pulls/70/commits")
    .reply(200, [])
    .get("/repos/zulip/zulipbot/issues/70/comments?per_page=100")
    .reply(200, []);
  await pull.run(bot, bigPayload);

  scope.done();
});

// An opened PR whose description and commit both fix #42.
function fixing(
  number: number,
): EmitterWebhookEvent<"pull_request" | "pull_request_review">["payload"] {
  return partialMock({
    action: "opened",
    pull_request: {
      number,
      title: "compose: Fix bug.",
      user: { login: "octocat" },
      body: "Fixes #42",
      additions: 0,
      deletions: 0,
    },

    repository: {
      owner: { login: "zulip" },
      name: "zulipbot",
    },
  });
}

// The requests for a PR that fixes #42, up to copying labels.
function referencing(number: number) {
  return nock("https://api.github.com")
    .get(`/repos/zulip/zulipbot/issues/${number}/labels`)
    .reply(200, [{ name: "size: XS" }])
    .get("/repos/zulip/zulipbot/issues/42")
    .times(2)
    .reply(200, { pull_request: false, state: "open" })
    .get(`/repos/zulip/zulipbot/pulls/${number}/commits`)
    .reply(200, [{ commit: { message: "compose: Fix bug.\n\nFixes #42." } }])
    .get(`/repos/zulip/zulipbot/issues/${number}/comments?per_page=100`)
    .reply(200, []);
}

void test("pull: Copies labels from a referenced issue, except excluded ones", async () => {
  const scope = referencing(73)
    .get("/repos/zulip/zulipbot/issues/42/labels")
    .reply(200, [{ name: "bug" }, { name: "help wanted" }])
    .post("/repos/zulip/zulipbot/issues/73/labels", { labels: ["bug"] })
    .reply(200);
  await pull.run(bot, fixing(73));

  scope.done();
});

void test("pull: Copies no labels when copying is off", async () => {
  const { labels } = bot.config.pulls.references;
  bot.config.pulls.references.labels = false;
  try {
    const scope = referencing(74);
    await pull.run(bot, fixing(74));
    scope.done();
  } finally {
    bot.config.pulls.references.labels = labels;
  }
});
