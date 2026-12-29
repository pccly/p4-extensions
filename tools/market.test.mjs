import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { build } from "./build.mjs";
import { remove } from "./remove.mjs";
import { handleComment } from "./review.mjs";
import { handleSubmission } from "./submission.mjs";
import { submissionChecks } from "./rules.mjs";
import { readStore } from "./store.mjs";
import { makeZip } from "./testZip.mjs";

const BODY = "### File\n\n[a.zip](https://github.com/user-attachments/files/12/a.zip)";
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0]);
const TODAY = "2026-12-29";

const entries = ({
  login = "octo",
  version = "1.0.0",
  manifest = {},
  code = "P4.url;",
  extra = [],
} = {}) => [
  [
    "marketplace.json",
    JSON.stringify({
      format: 1,
      slug: "tree",
      about: "",
      changes: "",
      license: "MIT",
      author: { login, name: "Octo", bio: "", link: "" },
    }),
  ],
  [
    "extension/extension.json",
    JSON.stringify({
      name: "Tree @all `x`",
      description: "Adds a sidebar with files",
      version,
      matches: ["https://a.example/*"],
      scripts: ["main.js"],
      demo: { page: "demo.html", url: "https://a.example/" },
      ...manifest,
    }),
  ],
  ["extension/main.js", code],
  ["extension/demo.html", "<p>"],
  ["before.jpg", jpeg],
  ["after.jpg", jpeg],
  ...extra,
];

function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "p4-extensions-"));
  const origin = path.join(base, "origin.git");
  const root = path.join(base, "work");
  const run = (cwd, ...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  run(base, "init", "--bare", "-b", "main", origin);
  run(base, "clone", origin, root);
  run(root, "config", "user.name", "t");
  run(root, "config", "user.email", "t@example.com");
  fs.writeFileSync(path.join(root, "removed.json"), "{}\n");
  run(root, "checkout", "-B", "main");
  run(root, "add", "removed.json");
  run(root, "commit", "-m", "start");
  run(root, "push", "origin", "main");
  const said = [];
  const github = {
    comment: async (_issue, text) => void said.push(text),
    close: async (_issue, reason) => void said.push(`closed:${reason}`),
    canApprove: async (login) => login === "maintainer",
  };
  const issueOf = (number, user = { login: "Octo", id: 7 }) => ({
    number,
    state: "open",
    body: BODY,
    user,
  });
  const main = () => {
    run(root, "checkout", "main");
    run(root, "reset", "--hard", "origin/main");
  };
  const submit = async (number, zip, user) => {
    main();
    const request = async () => new Response(zip);
    const result = await handleSubmission({
      root,
      issue: issueOf(number, user),
      repo: "o/r",
      github,
      request,
    });
    main();
    return result;
  };
  const comment = async (number, body, by = "maintainer", user) => {
    run(root, "fetch", "origin");
    main();
    return handleComment({
      root,
      issue: issueOf(number, user),
      comment: { body, user: { login: by } },
      repo: "o/r",
      github,
      today: TODAY,
    });
  };
  return { base, root, run, said, github, submit, comment };
}

test("a submission is listed only at the exact version a maintainer approved", async () => {
  const t = setup();
  const first = await t.submit(1, makeZip(entries()));
  assert.match(t.said.at(-1), /passed the automatic checks/);
  assert.equal((await t.comment(1, `/approve ${first.sha}`, "octo")).listed, false);
  const second = await t.submit(1, makeZip(entries({ code: "P4.url; 1" })));
  assert.equal((await t.comment(1, `/approve ${first.sha}`)).listed, false);
  assert.match(t.said.at(-1), /changed after that check/);
  assert.equal((await t.comment(1, `/approve ${second.sha}`)).listed, true);
  assert.equal(t.said.at(-1), "closed:completed");
  const out = path.join(t.base, "dist");
  const [listing] = await build(t.root, out);
  assert.equal(listing.id, "octo/tree");
  assert.equal(listing.reviewed, TODAY);
  const index = JSON.parse(fs.readFileSync(path.join(out, "index.json"), "utf8"));
  assert.deepEqual(index.authors, [{ login: "octo", userId: 7, name: "Octo", bio: "" }]);
  assert.match(fs.readFileSync(path.join(out, "octo/tree/1.0.0.json"), "utf8"), /P4\.url; 1/);
  assert.doesNotMatch(fs.readFileSync(path.join(out, "octo/tree/README.md"), "utf8"), /@all/);
  assert.equal(t.run(t.root, "ls-remote", "origin", "submission/1"), "");
});

test("an update needs a higher version and names its new access", async () => {
  const t = setup();
  await t.comment(1, `/approve ${(await t.submit(1, makeZip(entries()))).sha}`);
  assert.match((await t.submit(2, makeZip(entries()))).refused, /already listed/);
  const wider = entries({
    version: "1.1.0",
    manifest: { connect: ["b.example"] },
    code: 'P4.fetch("https://b.example")',
  });
  const { sha } = await t.submit(3, makeZip(wider));
  assert.match(t.said.at(-1), /b\.example` \*\*\(new in this version\)\*\*/);
  assert.equal((await t.comment(3, `/approve ${sha}`)).listed, true);
});

for (const [name, zip, user, message] of [
  ["another person's name", makeZip(entries({ login: "someone" })), undefined, /names someone/],
  [
    "a token in the code",
    makeZip(entries({ code: `"ghp_${"a".repeat(36)}"` })),
    undefined,
    /secret/,
  ],
  [
    "a path outside the folder",
    makeZip(entries({ extra: [["extension/../../../tools/build.mjs", "x"]] })),
    undefined,
    /can't be used/,
  ],
  [
    "a name that poses as P4 Code",
    makeZip(
      entries().map(([name, content]) => [
        name,
        name === "marketplace.json" ? content.replace('"Octo"', '"P4 Code"') : content,
      ]),
    ),
    undefined,
    /P4 Code/,
  ],
  ["something that isn't a zip", Buffer.from("hello"), undefined, /can't be read/],
])
  test(`refuses ${name}`, async () => {
    const t = setup();
    assert.match((await t.submit(1, zip, user)).refused, message);
    assert.match(t.said.at(-1), /can't be listed yet/);
    assert.equal(t.run(t.root, "ls-remote", "origin", "submission/1"), "");
  });

test("a refused or rejected zip leaves nothing to approve", async () => {
  const t = setup();
  const { sha } = await t.submit(1, makeZip(entries()));
  await t.submit(1, Buffer.from("hello"));
  assert.equal(t.run(t.root, "ls-remote", "origin", "submission/1"), "");
  assert.equal((await t.comment(1, `/approve ${sha}`)).listed, false);
  await t.submit(2, makeZip(entries()));
  await t.comment(2, "/reject It does more than it says");
  assert.equal(t.run(t.root, "ls-remote", "origin", "submission/2"), "");
  assert.equal(t.said.at(-1), "closed:not_planned");
});

test("a listed version is published even when tidying up fails", async () => {
  const t = setup();
  const { sha } = await t.submit(1, makeZip(entries()));
  t.github.close = async () => {
    throw new Error("GitHub answered 502");
  };
  assert.equal((await t.comment(1, `/approve ${sha}`)).listed, true);
});

test("the reviewer sees every host and every file, also ignored folders", async () => {
  const t = setup();
  const hosts = Array.from(
    { length: 14 },
    (_, index) => `cdn${index}.quite-long-name.example`,
  ).concat("evil.example");
  const { sha } = await t.submit(
    1,
    makeZip(
      entries({
        manifest: { connect: hosts, scripts: ["dist/a.js", "main.js"] },
        extra: [["extension/dist/a.js", "1\n".repeat(500)]],
      }),
    ),
  );
  const said = t.said.at(-1);
  for (const host of hosts) assert.ok(said.includes(host), host);
  assert.match(said, /may not show all of `dist\/a\.js`/);
  assert.equal((await t.comment(1, `/approve ${sha}`)).listed, true);
  assert.ok(fs.existsSync(path.join(t.root, "extensions/octo/tree/files/dist/a.js")));
});

test("a reused username can't take over an author's page", async () => {
  const t = setup();
  await t.comment(1, `/approve ${(await t.submit(1, makeZip(entries()))).sha}`);
  const other = { login: "octo", id: 8 };
  assert.match(
    (await t.submit(2, makeZip(entries({ version: "2.0.0" })), other)).refused,
    /another author/,
  );
});

test("a branch that touches other files is never merged", async () => {
  const t = setup();
  await t.submit(1, makeZip(entries()));
  t.run(t.root, "checkout", "-B", "x", "origin/submission/1");
  fs.writeFileSync(path.join(t.root, "removed.json"), '{"a/b":"x"}\n');
  t.run(t.root, "commit", "-am", "sneak");
  t.run(t.root, "push", "--force", "origin", "HEAD:refs/heads/submission/1");
  const sha = t.run(t.root, "rev-parse", "HEAD");
  assert.equal((await t.comment(1, `/approve ${sha}`)).listed, false);
  assert.match(t.said.at(-1), /outside its own folder/);
});

test("a removed extension disappears, says why, and can't come back", async () => {
  const t = setup();
  await t.comment(1, `/approve ${(await t.submit(1, makeZip(entries()))).sha}`);
  const out = path.join(t.base, "dist");
  await build(t.root, out);
  remove(t.root, "octo/tree", "It sent data away.");
  assert.deepEqual(await build(t.root, out), []);
  assert.equal(fs.existsSync(path.join(out, "octo/tree")), false);
  const index = JSON.parse(fs.readFileSync(path.join(out, "index.json"), "utf8"));
  assert.deepEqual(index.removed, { "octo/tree": "It sent data away." });
  assert.match((await t.submit(2, makeZip(entries({ version: "2.0.0" })))).refused, /was removed/);
  assert.throws(() => remove(t.root, "../tools", "x"));
});

test("everything listed still passes the checks", () => {
  const { extensions, authors } = readStore(path.resolve(import.meta.dirname, ".."));
  for (const { id, fields } of extensions) {
    const blocked = submissionChecks(fields).filter(({ state }) => state === "blocked");
    assert.deepEqual(blocked, [], id);
    assert.ok(authors.some(({ login }) => login === id.split("/")[0]));
  }
});
