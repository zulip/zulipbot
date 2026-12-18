import type { RestEndpointMethodTypes } from "@octokit/rest";
import type { EmitterWebhookEvent } from "@octokit/webhooks/types";
import { RequestError } from "@octokit/request-error";
import _ from "lodash";
import type { Bot } from "../bot.ts";

const keywords = [
  "close",
  "closes",
  "closed",
  "fix",
  "fixes",
  "fixed",
  "resolve",
  "resolves",
  "resolved",
];

class ReferenceSearch {
  /**
   * The Bot that instantiated this template
   */
  bot: Bot;
  /**
   * The number of the pull request this search applies to
   */
  number: number;
  /**
   * The description of the pull request this search applies to
   */
  body: string;
  /**
   * The name of the repository of the pull request this search applies to
   */
  repositoryName: string;
  /**
   * The owner of the repository of the pull request this search applies to
   */
  repositoryOwner: string;

  constructor(
    bot: Bot,
    pull:
      | RestEndpointMethodTypes["pulls"]["list"]["response"]["data"][number]
      | EmitterWebhookEvent<"pull_request">["payload"]["pull_request"],
    repo:
      | RestEndpointMethodTypes["pulls"]["list"]["response"]["data"][number]["base"]["repo"]
      | EmitterWebhookEvent<"pull_request">["payload"]["repository"],
  ) {
    this.bot = bot;
    this.number = pull.number;
    this.body = pull.body ?? "";
    this.repositoryName = repo.name;
    this.repositoryOwner = repo.owner.login;
  }

  /**
   * Finds all open referenced issues from a given string
   * by identifying keywords specified above.
   *
   * Keywords are sourced from
   * https://help.github.com/articles/closing-issues-using-keywords/
   *
   * Referenced issues are only closed when pull requests are merged,
   * not necessarily when commits are merged.
   *
   * @param strings Strings to find references in.
   * @returns Sorted array of all referenced issue numbers.
   */

  async find(strings: string[]) {
    const regex = new RegExp(
      `(?:${keywords.map((keyword) => _.escapeRegExp(keyword)).join("|")}):? #([0-9]+)`,
      "giv",
    );
    const issues = strings.flatMap((string) =>
      Array.from(string.matchAll(regex), (match) => Number(match[1])),
    );
    const uniqueIssues = [...new Set(issues)];

    // check matches for valid issue references
    const statusCheck = uniqueIssues.map(async (number) => {
      let issue;
      try {
        issue = await this.bot.octokit.issues.get({
          owner: this.repositoryOwner,
          repo: this.repositoryName,
          issue_number: number,
        });
      } catch (error) {
        if (error instanceof RequestError && error.status === 404) return false;
        throw error;
      }

      // valid references are open issues
      const isValid = !issue.data.pull_request && issue.data.state === "open";
      return isValid ? number : false;
    });
    // statusCheck is an array of promises, so use Promise.all
    const matchStatuses = await Promise.all(statusCheck);
    // remove strings that didn't contain any references
    const filteredMatches = matchStatuses.filter((number) => number !== false);
    return filteredMatches.toSorted((a, b) => a - b);
  }

  async getBody() {
    const bodyReferences = await this.find([this.body]);
    return bodyReferences;
  }

  async getCommits() {
    const commits = await this.bot.octokit.pulls.listCommits({
      owner: this.repositoryOwner,
      repo: this.repositoryName,
      pull_number: this.number,
    });

    const msgs = commits.data.map((c) => c.commit.message);
    const commitReferences = await this.find(msgs);

    return commitReferences;
  }
}

export default ReferenceSearch;
