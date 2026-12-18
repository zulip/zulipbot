import { RequestError } from "@octokit/request-error";
import type { Bot } from "../bot.ts";

/**
 * Returns true if the user is a member of the organization. The bot can
 * see private members only if its account is a member of the
 * organization. If not, GitHub redirects the request to the list of
 * public members. A failed request throws.
 */
export async function isOrgMember(bot: Bot, org: string, username: string) {
  try {
    await bot.octokit.orgs.checkMembershipForUser({ org, username });
    return true;
  } catch (error) {
    if (error instanceof RequestError && error.status === 404) return false;
    throw error;
  }
}
