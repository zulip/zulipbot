import { test, type TestContext } from "node:test";
import nock from "nock";
import { bot } from "../../../src/bot.ts";
import { isOrgMember } from "../../../src/structures/membership.ts";

nock.disableNetConnect();

void test("membership: A member is a member", async (t: TestContext) => {
  const scope = nock("https://api.github.com")
    .get("/orgs/zulip/members/octocat")
    .reply(204);

  t.assert.strictEqual(await isOrgMember(bot, "zulip", "octocat"), true);
  scope.done();
});

void test("membership: A user that GitHub does not find is not a member", async (t: TestContext) => {
  const scope = nock("https://api.github.com")
    .get("/orgs/zulip/members/octocat")
    .reply(404);

  t.assert.strictEqual(await isOrgMember(bot, "zulip", "octocat"), false);
  scope.done();
});

void test("membership: Follow the redirect to the public members", async (t: TestContext) => {
  const scope = nock("https://api.github.com")
    .get("/orgs/zulip/members/octocat")
    .reply(302, "", {
      Location: "https://api.github.com/orgs/zulip/public_members/octocat",
    })
    .get("/orgs/zulip/public_members/octocat")
    .reply(204);

  t.assert.strictEqual(await isOrgMember(bot, "zulip", "octocat"), true);
  scope.done();
});

void test("membership: A failed lookup throws", async (t: TestContext) => {
  const scope = nock("https://api.github.com")
    .get("/orgs/zulip/members/octocat")
    .reply(500);

  await t.assert.rejects(isOrgMember(bot, "zulip", "octocat"), {
    status: 500,
  });
  scope.done();
});
