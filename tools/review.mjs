import fs from "node:fs";
import { createGit, createGitHub, dropBranch, inCode } from "./github.mjs";
import { canSubmit, submissionChecks } from "./rules.mjs";
import {
  authorFile,
  extensionFolder,
  readAuthorFile,
  readExtension,
  readRemovedFile,
  setReviewed,
} from "./store.mjs";
import { branchOf } from "./submission.mjs";

const COMMAND = /^\/(approve|reject)(?:[ \t]+(\S[^\r\n]*))?/;

export function approve({ root, issue, sha, today }) {
  const git = createGit(root);
  const branch = branchOf(issue.number);
  if (!/^[a-f\d]{40}$/.test(sha ?? "")) throw new Error("Use the whole version from the check.");
  git.run("fetch", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`);
  if (git.run("rev-parse", `origin/${branch}`) !== sha)
    throw new Error("The submission changed after that check. Review the newest one.");
  const base = git.run("merge-base", "HEAD", sha);
  const changed = git
    .run("diff", "--no-renames", "--name-only", "-z", base, sha)
    .split("\0")
    .filter(Boolean);
  const login = issue.user.login.toLowerCase();
  const slugs = new Set(
    changed.flatMap((file) =>
      file.startsWith(`extensions/${login}/`) ? [file.split("/")[2]] : [],
    ),
  );
  const [slug] = slugs;
  const id = `${login}/${slug}`;
  const allowed = (file) =>
    file === authorFile(login) || file.startsWith(`${extensionFolder(id)}/`);
  if (slugs.size !== 1 || !changed.every(allowed))
    throw new Error("It changes files outside its own folder.");
  if (Object.hasOwn(readRemovedFile(root), id)) throw new Error("It was removed before.");
  const listed = readExtension(root, id)?.fields.version;
  const owner = readAuthorFile(root, login);
  if (owner && owner.userId !== issue.user.id) throw new Error("The folder has another owner.");
  git.identify();
  fs.rmSync(`${root}/${extensionFolder(id)}`, { recursive: true, force: true });
  git.run("checkout", sha, "--", extensionFolder(id), authorFile(login));
  const next = readExtension(root, id);
  if (!canSubmit(submissionChecks(next.fields, listed))) {
    git.run("reset", "--hard", "HEAD");
    throw new Error("It no longer passes the checks. Edit the issue to check it again.");
  }
  setReviewed(root, id, today);
  git.run("add", "--all", "--force", "--", extensionFolder(id), authorFile(login));
  git.run("commit", "-m", `feat: list ${id} ${next.fields.version} (#${issue.number})`);
  git.run("push", "origin", "HEAD:refs/heads/main");
  return { id, version: next.fields.version };
}

export async function handleComment({ root, issue, comment, repo, github, today }) {
  const [, action, detail] = COMMAND.exec(comment.body ?? "") ?? [];
  if (!action || issue.state !== "open" || issue.pull_request) return { listed: false };
  if (!(await github.canApprove(comment.user.login))) return { listed: false };
  if (action === "reject") {
    await github.comment(
      issue.number,
      `**This won't be listed.**\n\n${detail ? `> ${detail.replace(/@/g, "@\u200b")}` : "No reason was given."}`,
    );
    await github.close(issue.number, "not_planned");
    dropBranch(createGit(root), branchOf(issue.number));
    return { listed: false };
  }
  let approved;
  try {
    approved = approve({ root, issue, sha: detail?.trim(), today });
  } catch (error) {
    await github.comment(issue.number, `**It wasn't listed.** ${inCode(error.message)}`);
    return { listed: false };
  }
  const { id, version } = approved;
  for (const step of [
    () => dropBranch(createGit(root), branchOf(issue.number)),
    () =>
      github.comment(
        issue.number,
        `**${inCode(id)} ${inCode(version)} is approved.** It shows in P4 Code within a few minutes: https://github.com/${repo}/tree/catalog/${id}`,
      ),
    () => github.close(issue.number, "completed"),
  ])
    try {
      await step();
    } catch (error) {
      console.error(`Listed, but tidying up failed: ${error.message}`);
    }
  return { listed: true };
}

if (import.meta.main) {
  const { issue, comment } = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  const repo = process.env.GITHUB_REPOSITORY;
  const github = createGitHub({ token: process.env.GITHUB_TOKEN, repo });
  const today = new Date().toISOString().slice(0, 10);
  const result = await handleComment({ root: process.cwd(), issue, comment, repo, github, today });
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `listed=${result.listed}\n`);
}
