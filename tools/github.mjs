import { execFileSync } from "node:child_process";

export function createGitHub({ token, repo, fetch: request = fetch }) {
  const call = async (method, route, body) => {
    const response = await request(`https://api.github.com/repos/${repo}${route}`, {
      method,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${method} ${route}`);
    return response.status === 204 ? undefined : response.json();
  };
  return {
    comment: (issue, text) => call("POST", `/issues/${issue}/comments`, { body: text }),
    close: (issue, reason) =>
      call("PATCH", `/issues/${issue}`, { state: "closed", state_reason: reason }),
    canApprove: async (login) => {
      const { permission } = await call(
        "GET",
        `/collaborators/${encodeURIComponent(login)}/permission`,
      );
      return permission === "admin" || permission === "write";
    },
  };
}

export const createGit = (cwd) => {
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  return {
    run: git,
    identify: () => {
      git("config", "user.name", "github-actions[bot]");
      git("config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com");
    },
  };
};

export const inCode = (text) => `\`${String(text).replace(/[`\r\n]/g, " ")}\``;

export function dropBranch(git, branch) {
  if (git.run("ls-remote", "--heads", "origin", `refs/heads/${branch}`))
    git.run("push", "origin", "--delete", branch);
}
