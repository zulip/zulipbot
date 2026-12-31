import type { EmitterWebhookEvent } from "@octokit/webhooks/types";
import _ from "lodash";
import { assertDefined, assertPresent } from "ts-extras";
import type { Bot } from "../bot.ts";
import type { CommandPayload } from "../commands/index.ts";
import * as responses from "./responses/index.ts";

export const run = async function (
  bot: Bot,
  payload: EmitterWebhookEvent<"issues" | "issue_comment">["payload"],
) {
  const action = payload.action;
  const repo = payload.repository;

  if (
    "assignee" in payload &&
    payload.assignee &&
    bot.config.activity.issues.inProgress !== undefined
  ) {
    await responses.issueState.progress(bot, payload);
  }

  if (action === "labeled" || action === "unlabeled") {
    assertDefined(payload.label);
    await responses.areaLabel.run(bot, payload.issue, repo, payload.label);
  } else if (action === "closed" && bot.config.activity.issues.clearClosed) {
    responses.issueState.close(bot, payload.issue, repo);
  } else if (action === "reopened") {
    responses.issueState.reopen(bot, payload.issue);
  } else if (action === "opened" || action === "created") {
    await parse(bot, payload);
  }
};

async function parse(bot: Bot, payload: CommandPayload) {
  const data = "comment" in payload ? payload.comment : payload.issue;
  assertPresent(data.user);
  const commenter = data.user.login;
  const body = data.body;
  const username = bot.config.auth.username;

  if (commenter === username || body === null) return;

  const prefix = new RegExp(
    String.raw`@${_.escapeRegExp(username)} +(\w+)((?: +(?:--\w+|"[^"]+"))*)`,
    "gv",
  );
  for (const [, keyword, args] of stripMarkdownCode(body).matchAll(prefix)) {
    assertDefined(keyword);
    assertDefined(args);
    const file = bot.commands.get(keyword);

    if (file) {
      await file.run(bot, payload, commenter, args.trimStart());
    }
  }
}

type CodeFence = {
  character: "`" | "~";
  length: number;
};

function findLineEnd(text: string, start: number): number {
  let index = start;
  while (index < text.length && text[index] !== "\n" && text[index] !== "\r") {
    index += 1;
  }

  return index;
}

function skipNewline(text: string, index: number): number {
  if (text[index] === "\r" && text[index + 1] === "\n") {
    return index + 2;
  }

  if (text[index] === "\n" || text[index] === "\r") {
    return index + 1;
  }

  return index;
}

function countBackticks(text: string, start: number): number {
  let index = start;
  while (index < text.length && text[index] === "`") {
    index += 1;
  }

  return index - start;
}

function matchOpeningFence(line: string): CodeFence | undefined {
  // Per CommonMark, backtick fence info strings cannot contain backticks.
  const backtickMatch = /^ {0,3}(?<marker>`{3,})[^`]*$/v.exec(line);
  if (backtickMatch?.groups?.["marker"] !== undefined) {
    return { character: "`", length: backtickMatch.groups["marker"].length };
  }

  const tildeMatch = /^ {0,3}(?<marker>~{3,})(?:[^~].*)?$/v.exec(line);
  return tildeMatch?.groups?.["marker"] === undefined
    ? undefined
    : { character: "~", length: tildeMatch.groups["marker"].length };
}

function isClosingFence(
  line: string,
  character: "`" | "~",
  minimumLength: number,
): boolean {
  const match = /^ {0,3}(?<marker>`{3,}|~{3,})[\t ]*$/v.exec(line);
  const marker = match?.groups?.["marker"];
  return (
    marker !== undefined &&
    marker.startsWith(character) &&
    marker.length >= minimumLength
  );
}

function skipFencedCodeBlock(
  body: string,
  start: number,
  fence: CodeFence,
): number {
  let index = start;
  while (index < body.length) {
    const innerEnd = findLineEnd(body, index);
    const innerLine = body.slice(index, innerEnd);
    index = skipNewline(body, innerEnd);
    if (isClosingFence(innerLine, fence.character, fence.length)) {
      break;
    }
  }

  return index;
}

function findClosingBackticks(
  text: string,
  start: number,
  tickCount: number,
): number {
  let index = start;
  let isLineStart = false;

  while (index < text.length) {
    if (isLineStart) {
      const lineEnd = findLineEnd(text, index);
      const line = text.slice(index, lineEnd);
      if (/^[\t ]*$/v.test(line) || matchOpeningFence(line) !== undefined) {
        return -1;
      }
    }

    if (text[index] === "`") {
      const runLength = countBackticks(text, index);
      if (runLength === tickCount) {
        return index;
      }

      index += runLength;
      isLineStart = false;
      continue;
    }

    if (text[index] === "\r" || text[index] === "\n") {
      index = skipNewline(text, index);
      isLineStart = true;
      continue;
    }

    index += 1;
    isLineStart = false;
  }

  return -1;
}

function findHtmlCommentEnd(
  body: string,
  start: number,
  hasClosingComment: boolean,
): { end: number; hasClosingComment: boolean } {
  // Per CommonMark §6.6, <!--> and <!---> are valid empty HTML comments.
  if (body.startsWith("<!-->", start)) {
    return { end: start + 5, hasClosingComment };
  }

  if (body.startsWith("<!--->", start)) {
    return { end: start + 6, hasClosingComment };
  }

  if (!hasClosingComment) {
    return { end: -1, hasClosingComment: false };
  }

  const commentEnd = body.indexOf("-->", start + 4);
  return commentEnd === -1
    ? { end: -1, hasClosingComment: false }
    : { end: commentEnd + 3, hasClosingComment: true };
}

/**
 * Strip Markdown fenced code blocks, inline code spans, and HTML comments
 * so bot commands quoted as examples are ignored without suppressing real
 * commands elsewhere in the same comment.
 */
function stripMarkdownCode(body: string): string {
  const output: string[] = [];
  let index = 0;
  let isLineStart = true;
  let hasClosingHtmlComment = true;

  while (index < body.length) {
    if (isLineStart) {
      const lineEnd = findLineEnd(body, index);
      const fence = matchOpeningFence(body.slice(index, lineEnd));
      if (fence !== undefined) {
        index = skipFencedCodeBlock(body, skipNewline(body, lineEnd), fence);
        output.push("\n");
        isLineStart = true;
        continue;
      }
    }

    if (body.startsWith("<!--", index)) {
      const result = findHtmlCommentEnd(body, index, hasClosingHtmlComment);
      hasClosingHtmlComment = result.hasClosingComment;
      if (result.end !== -1) {
        index = result.end;
        output.push("\n");
        isLineStart = false;
        continue;
      }
    }

    if (body[index] === "`") {
      const tickCount = countBackticks(body, index);
      const closingStart = findClosingBackticks(
        body,
        index + tickCount,
        tickCount,
      );
      if (closingStart !== -1) {
        index = closingStart + tickCount;
        output.push("\n");
        isLineStart = false;
        continue;
      }

      output.push(body.slice(index, index + tickCount));
      index += tickCount;
      isLineStart = false;
      continue;
    }

    if (
      body[index] === "\\" &&
      (body[index + 1] === "\\" || body[index + 1] === "`")
    ) {
      output.push(body.slice(index, index + 2));
      index += 2;
      isLineStart = false;
      continue;
    }

    if (body[index] === "\r" || body[index] === "\n") {
      const nextIndex = skipNewline(body, index);
      output.push(body.slice(index, nextIndex));
      index = nextIndex;
      isLineStart = true;
      continue;
    }

    output.push(body.slice(index, index + 1));
    index += 1;
    isLineStart = false;
  }

  return output.join("");
}
