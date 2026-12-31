import { test, type TestContext } from "node:test";
import type { EmitterWebhookEvent } from "@octokit/webhooks";
import { partialMock } from "partial-mock";
import { assertDefined } from "ts-extras";
import { bot } from "../../../src/bot.ts";
import * as issue from "../../../src/events/issue.ts";

type RecordedCall = {
  command: string;
  commenter: string;
  args: string;
};

function commentPayload(
  body: string,
  commenter = "octocat",
): EmitterWebhookEvent<"issue_comment.created">["payload"] {
  return partialMock({
    action: "created",
    comment: {
      user: { login: commenter },
      body,
    },
    issue: {
      number: 210,
      user: { login: commenter },
    },
    repository: {
      owner: { login: "zulip" },
      name: "zulipbot",
    },
  });
}

function issuePayload(
  body: string | null,
): EmitterWebhookEvent<"issues.opened">["payload"] {
  return partialMock({
    action: "opened",
    issue: {
      number: 210,
      user: { login: "johanehinger" },
      body,
    },
    repository: {
      owner: { login: "zulip" },
      name: "zulipbot",
    },
  });
}

async function runAndRecordCommands(
  payload: EmitterWebhookEvent<"issues" | "issue_comment">["payload"],
): Promise<RecordedCall[]> {
  const calls: RecordedCall[] = [];
  const originalUsername = bot.config.auth.username;
  const originalCommands = new Map(bot.commands);

  bot.config.auth.username = "zulipbot";
  for (const [alias, handler] of originalCommands) {
    bot.commands.set(alias, {
      aliasPath: handler.aliasPath,
      async run(_bot, _payload, commenter, args) {
        calls.push({ command: alias, commenter, args });
      },
    });
  }

  try {
    await issue.run(bot, payload);
  } finally {
    if (originalUsername === undefined) {
      delete bot.config.auth.username;
    } else {
      bot.config.auth.username = originalUsername;
    }

    bot.commands.clear();
    for (const [alias, handler] of originalCommands) {
      bot.commands.set(alias, handler);
    }
  }

  return calls;
}

async function runAllComments(bodies: string[]): Promise<RecordedCall[][]> {
  return Array.fromAsync(bodies, async (body) =>
    runAndRecordCommands(commentPayload(body)),
  );
}

async function runAllIssues(bodies: string[]): Promise<RecordedCall[][]> {
  return Array.fromAsync(bodies, async (body) =>
    runAndRecordCommands(issuePayload(body)),
  );
}

void test("issue: Ignores commands inside language-tagged fenced code blocks (issue #210)", async (t: TestContext) => {
  const bodies = [
    "```console\n@zulipbot claim\n```",
    "```console\r\n@zulipbot claim\r\n```",
    "```text\n@zulipbot claim\n```",
    "```bash\r\n@zulipbot claim --force\r\n```",
    // Exact nested 4-backtick + trailing-spaces structure from issue #210
    "````  \r\n```console  \r\n@zulipbot claim \r\n```  \r\n```` \r\n\r\n```console  \r\n@zulipbot claim \r\n``` ",
  ];

  t.assert.deepStrictEqual(
    await runAllComments(bodies),
    bodies.map(() => []),
  );
  t.assert.deepStrictEqual(
    await runAllIssues(bodies),
    bodies.map(() => []),
  );
});

void test("issue: Ignores commands inside backtick and tilde fences with indentation and varying lengths", async (t: TestContext) => {
  const bodies = [
    "```\n@zulipbot claim\n```",
    "```\r\n@zulipbot claim\r\n```",
    "~~~bash\n@zulipbot claim\n~~~",
    "~~~\r\n@zulipbot claim\r\n~~~~",
    "````\n@zulipbot claim\n````",
    "   ```console\n@zulipbot claim\n   ```",
    "  ~~~text\n@zulipbot claim\n  ~~~  ",
    // Closing fence shorter than opening fence does not close the block
    "````\n```\n@zulipbot claim\n````",
    // Closing fence with info string does not close the block
    "```\n```text\n@zulipbot claim\n```",
    // Unclosed fenced code block extends to end of comment
    "```console\n@zulipbot claim",
  ];

  t.assert.deepStrictEqual(
    await runAllComments(bodies),
    bodies.map(() => []),
  );
});

void test("issue: Ignores commands inside multi-line code blocks with surrounding lines", async (t: TestContext) => {
  const bodies = [
    "```text\nTo claim an issue, comment:\n@zulipbot claim\nThen wait for assignment.\n```",
    '~~~bash\n# Example usage\n@zulipbot add "bug"\n@zulipbot claim\n~~~',
  ];

  t.assert.deepStrictEqual(
    await runAllComments(bodies),
    bodies.map(() => []),
  );
});

void test("issue: Ignores commands inside inline code spans", async (t: TestContext) => {
  const bodies = [
    "Use `@zulipbot claim` to claim an issue.",
    "Use `run @zulipbot claim here` in a comment.",
    "Use ``@zulipbot claim`` to claim an issue.",
    "Use `` @zulipbot claim `` to claim an issue.",
    "Use ``@zulipbot `claim` `` or ```@zulipbot claim``` in docs.",
    "Use `@zulipbot\nclaim` or `@zulipbot \r\nclaim` carefully.",
    'Example: `@zulipbot add "bug"`.',
    "Do not join @zulipbot `foo` claim across a code span.",
  ];

  t.assert.deepStrictEqual(
    await runAllComments(bodies),
    bodies.map(() => []),
  );
});

void test("issue: Ignores commands inside HTML comments", async (t: TestContext) => {
  const bodies = ["<!-- @zulipbot claim -->", "<!--\n@zulipbot claim\n-->"];

  t.assert.deepStrictEqual(
    await runAllComments(bodies),
    bodies.map(() => []),
  );
});

void test("issue: Executes real commands outside code blocks even when repeated inside code", async (t: TestContext) => {
  const fencedThenReal =
    "Docs say:\n```console\n@zulipbot claim\n```\nI'll take it!\n@zulipbot claim";
  t.assert.deepStrictEqual(
    await runAndRecordCommands(commentPayload(fencedThenReal)),
    [{ command: "claim", commenter: "octocat", args: "" }],
  );

  const inlineThenReal = "Trying `@zulipbot claim` now:\n@zulipbot claim";
  t.assert.deepStrictEqual(
    await runAndRecordCommands(commentPayload(inlineThenReal)),
    [{ command: "claim", commenter: "octocat", args: "" }],
  );

  const realWithMultipleCommands =
    'Explaining `@zulipbot claim` and:\n```text\n@zulipbot add "ignored"\n```\n@zulipbot add "bug"\n@zulipbot claim --force';
  t.assert.deepStrictEqual(
    await runAndRecordCommands(commentPayload(realWithMultipleCommands)),
    [
      { command: "add", commenter: "octocat", args: '"bug"' },
      { command: "claim", commenter: "octocat", args: "--force" },
    ],
  );
});

void test("issue: Does not let unclosed backticks or comment/fence interactions swallow real commands", async (t: TestContext) => {
  const strayBacktickAcrossParagraphs =
    "Stray backtick ` in paragraph one.\n\n@zulipbot claim\n\nAnother ` in paragraph three.";
  t.assert.deepStrictEqual(
    await runAndRecordCommands(commentPayload(strayBacktickAcrossParagraphs)),
    [{ command: "claim", commenter: "octocat", args: "" }],
  );

  const fenceInsideHtmlComment = "<!--\n```\n-->\n@zulipbot claim";
  t.assert.deepStrictEqual(
    await runAndRecordCommands(commentPayload(fenceInsideHtmlComment)),
    [{ command: "claim", commenter: "octocat", args: "" }],
  );

  const htmlCommentStartInsideFence =
    "```html\n<!-- example\n```\n@zulipbot claim\n<!-- end -->";
  t.assert.deepStrictEqual(
    await runAndRecordCommands(commentPayload(htmlCommentStartInsideFence)),
    [{ command: "claim", commenter: "octocat", args: "" }],
  );

  const htmlCommentMarkersInInlineCode =
    "Wrap with `<!--` then @zulipbot claim and `-->`.";
  t.assert.deepStrictEqual(
    await runAndRecordCommands(commentPayload(htmlCommentMarkersInInlineCode)),
    [{ command: "claim", commenter: "octocat", args: "" }],
  );

  const escapedBackticksBeforeCommand = String.raw`Literal \`backticks\` then @zulipbot claim`;
  t.assert.deepStrictEqual(
    await runAndRecordCommands(commentPayload(escapedBackticksBeforeCommand)),
    [{ command: "claim", commenter: "octocat", args: "" }],
  );

  // CommonMark §6.6 empty HTML comments must not swallow commands before a later -->
  t.assert.deepStrictEqual(
    await runAndRecordCommands(commentPayload("<!--> @zulipbot claim -->")),
    [{ command: "claim", commenter: "octocat", args: "" }],
  );
  t.assert.deepStrictEqual(
    await runAndRecordCommands(commentPayload("<!---> @zulipbot claim -->")),
    [{ command: "claim", commenter: "octocat", args: "" }],
  );

  // Repeated unclosed <!-- must stay linear-time and preserve trailing commands
  const manyUnclosedComments = `${"<!-- ".repeat(20_000)}@zulipbot claim`;
  t.assert.deepStrictEqual(
    await runAndRecordCommands(commentPayload(manyUnclosedComments)),
    [{ command: "claim", commenter: "octocat", args: "" }],
  );
});

void test("issue: Ignores bot's own comments and null bodies", async (t: TestContext) => {
  t.assert.deepStrictEqual(
    await runAndRecordCommands(commentPayload("@zulipbot claim", "zulipbot")),
    [],
  );
  t.assert.deepStrictEqual(await runAndRecordCommands(issuePayload(null)), []);
  const claimCommand = bot.commands.get("claim");
  assertDefined(claimCommand);
});
