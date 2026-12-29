import fs from "node:fs";
import { createGit, createGitHub, dropBranch, inCode } from "./github.mjs";
import {
  accessAdded,
  accessOf,
  canSubmit,
  isLogin,
  projectFiles,
  readAuthor,
  readSubmissionZip,
  submissionChecks,
} from "./rules.mjs";
import {
  authorFile,
  extensionFolder,
  readAuthorFile,
  readExtension,
  readRemovedFile,
  writeAuthor,
  writeExtension,
} from "./store.mjs";

const ATTACHMENT = /https:\/\/github\.com\/user-attachments\/files\/\d+\/[\w.%-]+\.zip/;
const MAX_BYTES = 5 * 1024 * 1024;
export const branchOf = (issue) => `submission/${issue}`;

export class Refused extends Error {}
const refuse = (message) => {
  throw new Refused(message);
};

export async function download(body, request = fetch) {
  const url = ATTACHMENT.exec(body ?? "")?.[0];
  if (!url) refuse("There is no zip file in this submission. Drop the one P4 Code saved into it.");
  const response = await request(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok || !response.body) refuse("GitHub didn't return the zip file. Attach it again.");
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > MAX_BYTES) refuse("The zip file is larger than 5 MB.");
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export async function prepare(root, bytes, user) {
  const submission = await readSubmissionZip(bytes).catch((error) => refuse(error.message));
  const login = user.login.toLowerCase();
  if (!isLogin(login)) refuse("Submissions need a personal GitHub account.");
  if (submission.author.login !== login)
    refuse(
      `This zip names ${submission.author.login} as its author, but ${login} sent it. Change the GitHub username on your page in P4 Code, then submit it again.`,
    );
  const known = readAuthorFile(root, login);
  if (known && known.userId !== user.id)
    refuse("This GitHub username belonged to another author. A maintainer has to look at it.");
  const id = `${login}/${submission.slug}`;
  const reason = readRemovedFile(root)[id];
  if (reason !== undefined) refuse(`${id} was removed from the marketplace: ${reason}`);
  const listed = readExtension(root, id);
  const checks = submissionChecks(submission.fields, listed?.fields.version);
  if (!canSubmit(checks))
    refuse(
      checks
        .filter(({ state }) => state === "blocked")
        .map(({ title, hint }) => `${title}. ${hint ?? ""}`)
        .join("\n"),
    );
  const author = readAuthor({ ...submission.author, login, userId: user.id });
  writeExtension(root, id, {
    about: submission.about,
    changes: submission.changes,
    reviewed: "",
    files: projectFiles(submission.fields),
    before: submission.before,
    after: submission.after,
  });
  writeAuthor(root, author);
  return { id, author, fields: submission.fields, listed, checks };
}

const MANY_LINES = 400;
const MANY_BYTES = 20_000;

export function report({ id, author, fields, listed, checks }, { repo, sha }) {
  const added = listed ? accessAdded(listed.fields, fields) : [];
  const notes = checks.filter(({ state }) => state === "warning");
  const files = projectFiles(fields).map(({ path, text }) => ({
    path,
    lines: text.split("\n").length,
    bytes: Buffer.byteLength(text),
  }));
  const long = files.filter(({ lines, bytes }) => lines > MANY_LINES || bytes > MANY_BYTES);
  const access = accessOf(fields).filter((line) => !line.startsWith("Send and read data on"));
  return [
    `**${inCode(id)} ${inCode(fields.version)} passed the automatic checks.** They find common problems only. A maintainer reads the code next.`,
    "",
    `Name: ${inCode(fields.name)}. Author: ${inCode(author.name)}, GitHub user ${inCode(author.login)}.`,
    listed ? `It updates version ${inCode(listed.fields.version)}.` : "It is new.",
    "",
    "What it can do:",
    ...access.map(
      (line) => `- ${inCode(line)}${added.includes(line) ? " **(new in this version)**" : ""}`,
    ),
    ...fields.connect.map(
      (host) =>
        `- Send and read data on ${inCode(host)}${listed && !listed.fields.connect.includes(host) ? " **(new in this version)**" : ""}`,
    ),
    ...(notes.length
      ? ["", "Worth a look:", ...notes.map(({ title, hint }) => `- ${inCode(`${title}. ${hint}`)}`)]
      : []),
    "",
    `Its ${files.length} files:`,
    ...files.map(({ path, lines }) => `- ${inCode(path)}: ${lines} lines`),
    ...(long.length
      ? [
          "",
          `**GitHub may not show all of ${long.map(({ path }) => inCode(path)).join(", ")} in the list of changes.** Open those files themselves.`,
        ]
      : []),
    "",
    `[Read the changes](https://github.com/${repo}/compare/main...${sha}) or [open every file](https://github.com/${repo}/tree/${sha}/${extensionFolder(id)}/files)`,
    "",
    "Maintainers, to list exactly this version:",
    "```",
    `/approve ${sha}`,
    "```",
  ].join("\n");
}

export async function handleSubmission({ root, issue, repo, github, request }) {
  const git = createGit(root);
  const branch = branchOf(issue.number);
  try {
    const prepared = await prepare(root, await download(issue.body, request), issue.user);
    git.identify();
    git.run("checkout", "-B", branch);
    git.run(
      "add",
      "--force",
      "--",
      extensionFolder(prepared.id),
      authorFile(prepared.author.login),
    );
    git.run(
      "commit",
      "-m",
      `feat: submit ${prepared.id} ${prepared.fields.version} (#${issue.number})`,
    );
    git.run("push", "--force", "origin", `HEAD:refs/heads/${branch}`);
    const sha = git.run("rev-parse", "HEAD");
    await github.comment(issue.number, report(prepared, { repo, sha }));
    return { sha, id: prepared.id };
  } catch (error) {
    dropBranch(git, branch);
    if (!(error instanceof Refused)) {
      await github.comment(
        issue.number,
        "**The check itself failed, so nothing was listed.** Edit this issue to run it again. A maintainer can see what went wrong.",
      );
      throw error;
    }
    await github.comment(
      issue.number,
      `**This can't be listed yet.**\n\n${error.message
        .split("\n")
        .map((line) => `- ${inCode(line)}`)
        .join("\n")}\n\nEdit this issue and attach a new zip to try again.`,
    );
    return { refused: error.message };
  }
}

if (import.meta.main) {
  const { issue } = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  const repo = process.env.GITHUB_REPOSITORY;
  const github = createGitHub({ token: process.env.GITHUB_TOKEN, repo });
  console.log(await handleSubmission({ root: process.cwd(), issue, repo, github }));
}
