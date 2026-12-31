import assert from "node:assert/strict";
import { pageOf } from "./answers.ts";

export type FakePull = {
  number: number;
  branch: string;
  state: "open" | "closed";
  closedAt: string | null;
  merged: boolean;
  body?: string;
  title?: string;
  draft?: boolean;
  labels?: string[];
  baseBranch?: string;
  headCommit?: string;
  headRepo?: string | null;
  mergeCommit?: string | null;
  files?: { filename: string; previous_filename?: string }[];
  mergedWith?: { sha: string; merge_method: string };
  closes?: {
    repo: string;
    number: number;
    title: string;
    body: string;
    authorAssociation?: string | null;
  }[];
};

type FakeArtifact = { id: number; name: string; runId: number; expired: boolean };

type Conclusion = "success" | "failure" | "cancelled" | "timed_out" | "skipped" | null;

type FakeJob = {
  name: string;
  attempt: number;
  conclusion: Conclusion;
  startedAt: string;
  steps: { name: string; conclusion: Conclusion }[];
};

type FakeWorkflowRun = {
  id: number;
  workflow: string;
  branch?: string;
  commit?: string;
  createdAt: string;
  conclusion: Conclusion;
  jobs: FakeJob[];
};

type FakeCheckRun = {
  id: number;
  commit: string;
  name: string;
  status: "queued" | "in_progress" | "completed";
  conclusion: Conclusion;
};

type Files = Record<string, string>;

export type FakeRepo = {
  name?: string;
  renamedTo?: string;
  pulls: FakePull[];
  artifacts: FakeArtifact[];
  workflows: string[];
  workflowRuns: FakeWorkflowRun[];
  branches: Record<string, Files>;
  checkRuns?: FakeCheckRun[];
  mergeRefusal?: { status: number; message: string };
  onceContentsAreRead?: () => void;
  afterOpening?: (pull: FakePull) => void;
};

type Request = { method: string; url: string; sent: any };

export const REPO_PATH =
  /^\/repos\/([^/]+\/[^/]+)\/(pulls|commits|actions\/artifacts|actions\/workflows|actions\/runs|contents|git\/trees|git\/commits|git\/refs)(?:\/(.+))?$/;

const MAX_SENT_BYTES = 1024 * 1024;

const error = (status: number, message: string): Response => Response.json({ message }, { status });

const shaOf = (text: string): string => `sha-of-${Buffer.from(text).toString("base64url")}`;

const FIRST_OPENED_PULL = 30;

const headOf = ({ headRepo, branch }: FakePull): string =>
  `${(headRepo ?? "acme/shop").split("/")[0]}:${branch}`;

const nodeIdOf = ({ number }: FakePull): string => `PR_${number}`;

const pullAnswer = (pull: FakePull, repo = "acme/shop"): object => ({
  number: pull.number,
  node_id: nodeIdOf(pull),
  html_url: `https://github.com/acme/shop/pull/${pull.number}`,
  title: pull.title ?? "",
  body: pull.body ?? null,
  state: pull.state,
  draft: pull.draft ?? false,
  labels: (pull.labels ?? []).map((name) => ({ name })),
  closed_at: pull.closedAt,
  merged_at: pull.merged ? pull.closedAt : null,
  merge_commit_sha: pull.mergeCommit ?? null,
  base: { ref: pull.baseBranch ?? "main", repo: { full_name: repo } },
  head: {
    ref: pull.branch,
    sha: pull.headCommit ?? "",
    repo: pull.headRepo === null ? null : { full_name: pull.headRepo ?? repo },
  },
});

const DRAFT_CHANGE =
  /^mutation\(\$id:ID!\)\{(convertPullRequestToDraft|markPullRequestReadyForReview)\(input:\{pullRequestId:\$id\}\)/;

export function repoQueryAnswer(repo: FakeRepo, { query, variables }: any): Response {
  const [, change] = DRAFT_CHANGE.exec(query) ?? [];
  if (change) {
    const pull = repo.pulls.find((each) => nodeIdOf(each) === variables.id);
    assert.ok(pull, `GitHub's fake has no PR ${variables.id}`);
    pull.draft = change === "convertPullRequestToDraft";
    return Response.json({ data: { [change]: { pullRequest: { isDraft: pull.draft } } } });
  }
  assert.match(
    query,
    /closingIssuesReferences\(first:50\)\{nodes\{number title body authorAssociation repository/,
  );
  const { owner, name, number } = variables;
  if (repo.name !== undefined && `${owner}/${name}` !== repo.name) {
    const message = `Could not resolve to a Repository with the name '${owner}/${name}'.`;
    const errors = [{ type: "NOT_FOUND", path: ["repository"], message }];
    return Response.json({ data: { repository: null }, errors });
  }
  const pull = repo.pulls.find((each) => each.number === number);
  if (!pull) {
    const message = `Could not resolve to a PullRequest with the number of ${number}.`;
    const errors = [{ type: "NOT_FOUND", path: ["repository", "pullRequest"], message }];
    return Response.json({ data: { repository: { pullRequest: null } }, errors });
  }
  const nodes = (pull.closes ?? []).map(({ repo: nameWithOwner, ...ticket }) => ({
    ...ticket,
    repository: { nameWithOwner },
  }));
  return Response.json({
    data: { repository: { pullRequest: { closingIssuesReferences: { nodes } } } },
  });
}

export function repoAnswers(repo: FakeRepo): typeof answer {
  const trees: Files[] = [];
  const commits: Files[] = [];

  function answer(kind: string, rest: string, { method, url, sent }: Request): Response {
    const query = new URL(url).searchParams;
    switch (`${method} ${kind}`) {
      case "GET pulls": {
        if (!rest) {
          const head = query.get("head");
          const listed = repo.pulls
            .filter(({ state }) => state === (query.get("state") ?? "open"))
            .filter((pull) => head === null || head === headOf(pull));
          const { shown, headers } = pageOf(listed, url);
          return Response.json(
            shown.map((pull) => pullAnswer(pull, repo.renamedTo)),
            { headers },
          );
        }
        const [number, part] = rest.split("/");
        const pull = repo.pulls.find((each) => each.number === Number(number));
        if (!pull) return error(404, "Not Found");
        if (part === "files") {
          const { shown, headers } = pageOf(pull.files ?? [], url);
          return Response.json(shown, { headers });
        }
        return Response.json(pullAnswer(pull, repo.renamedTo));
      }
      case "PUT pulls": {
        const pull = repo.pulls.find(({ number }) => `${number}/merge` === rest);
        if (!pull) return error(404, "Not Found");
        if (repo.mergeRefusal) return error(repo.mergeRefusal.status, repo.mergeRefusal.message);
        if (pull.state !== "open") return error(405, "Pull Request is not mergeable");
        if (sent.sha !== pull.headCommit) return error(409, "Head branch was modified");
        Object.assign(pull, { state: "closed", merged: true, closedAt: "2026-12-31T12:00:00Z" });
        pull.mergedWith = { sha: sent.sha, merge_method: sent.merge_method };
        return Response.json({ merged: true, sha: "merge-commit" });
      }
      case "GET commits": {
        const [commit, part] = rest.split("/");
        assert.equal(part, "check-runs");
        const runs = (repo.checkRuns ?? []).filter((run) => run.commit === commit);
        const { shown, headers } = pageOf(runs, url);
        const check_runs = shown.map(({ id, name, status, conclusion }) => ({
          id,
          name,
          status,
          conclusion,
        }));
        return Response.json({ total_count: runs.length, check_runs }, { headers });
      }
      case "POST pulls": {
        const { title, body, head, base, draft } = sent;
        const opened: FakePull = {
          number: FIRST_OPENED_PULL + repo.pulls.length,
          branch: head,
          baseBranch: base,
          state: "open",
          closedAt: null,
          merged: false,
          title,
          body,
          draft,
        };
        if (repo.pulls.some((pull) => pull.state === "open" && headOf(pull) === headOf(opened))) {
          return error(422, "Validation Failed");
        }
        repo.pulls.push(opened);
        repo.afterOpening?.(opened);
        return Response.json(pullAnswer(opened, repo.renamedTo), { status: 201 });
      }
      case "GET actions/artifacts": {
        const { shown, headers } = pageOf(repo.artifacts, url);
        const artifacts = shown.map(({ id, name, runId, expired }) => ({
          id,
          name,
          expired,
          workflow_run: { id: runId },
        }));
        return Response.json({ total_count: repo.artifacts.length, artifacts }, { headers });
      }
      case "GET actions/workflows": {
        const workflow = rest.replace(/\/runs$/, "");
        if (!repo.workflows.includes(workflow)) return error(404, "Not Found");
        const asked = query.get("branch");
        const runs = repo.workflowRuns
          .filter((run) => run.workflow === workflow)
          .filter(({ branch }) => asked === null || branch === asked)
          .toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
        const { shown, headers } = pageOf(runs, url);
        const workflow_runs = shown.map(({ id, createdAt, conclusion, jobs }) => ({
          id,
          created_at: createdAt,
          run_attempt: Math.max(1, ...jobs.map(({ attempt }) => attempt)),
          status: conclusion === null ? "in_progress" : "completed",
          conclusion,
        }));
        return Response.json({ total_count: runs.length, workflow_runs }, { headers });
      }
      case "GET actions/runs": {
        if (!rest) {
          const asked = query.get("head_sha");
          const runs = repo.workflowRuns.filter(({ commit }) => asked === null || commit === asked);
          const { shown, headers } = pageOf(runs, url);
          const workflow_runs = shown.map(({ id, workflow, conclusion }) => ({
            id,
            path: `.github/workflows/${workflow}`,
            status: conclusion === null ? "in_progress" : "completed",
          }));
          return Response.json({ total_count: runs.length, workflow_runs }, { headers });
        }
        const run = repo.workflowRuns.find(({ id }) => `${id}/jobs` === rest);
        if (!run) return error(404, "Not Found");
        const latest = Math.max(...run.jobs.map(({ attempt }) => attempt));
        const jobs = run.jobs
          .filter(({ attempt }) => query.get("filter") === "all" || attempt === latest)
          .map(({ name, attempt, conclusion, startedAt, steps }) => ({
            name,
            run_attempt: attempt,
            conclusion,
            started_at: startedAt,
            steps,
          }));
        return Response.json({ total_count: jobs.length, jobs });
      }
      case "GET contents": {
        const ref = query.get("ref") ?? "main";
        const files = repo.branches[ref];
        if (!files) return error(404, `No commit found for the ref ${ref}`);
        const text = files[rest];
        if (text === undefined) return error(404, "Not Found");
        repo.onceContentsAreRead?.();
        repo.onceContentsAreRead = undefined;
        if (text.length > MAX_SENT_BYTES) {
          return Response.json({ type: "file", encoding: "none", content: "", sha: shaOf(text) });
        }
        const content = Buffer.from(text).toString("base64");
        return Response.json({ type: "file", encoding: "base64", content, sha: shaOf(text) });
      }
      case "PUT contents": {
        const files = repo.branches[sent.branch ?? "main"];
        if (!files) return error(404, `Branch ${sent.branch} not found`);
        const old = files[rest];
        if (old !== undefined && sent.sha === undefined) {
          return error(422, `Invalid request.\n\n"sha" wasn't supplied.`);
        }
        if (old !== undefined && sent.sha !== shaOf(old)) {
          return error(409, `${rest} does not match ${sent.sha}`);
        }
        files[rest] = Buffer.from(sent.content, "base64").toString();
        return Response.json({ commit: { sha: "new" } });
      }
      case "POST git/trees": {
        assert.equal(sent.base_tree, undefined);
        const entries = sent.tree as { path: string; content: string }[];
        trees.push(Object.fromEntries(entries.map(({ path, content }) => [path, content])));
        return Response.json({ sha: `tree-${trees.length - 1}` }, { status: 201 });
      }
      case "POST git/commits": {
        const tree = trees[Number(sent.tree.replace("tree-", ""))];
        if (!tree) return error(422, "Tree SHA does not exist");
        commits.push(tree);
        return Response.json({ sha: `commit-${commits.length - 1}` }, { status: 201 });
      }
      case "POST git/refs": {
        const branch = sent.ref.replace("refs/heads/", "");
        if (repo.branches[branch]) return error(422, "Reference already exists");
        const commit = commits[Number(sent.sha.replace("commit-", ""))];
        if (!commit) return error(422, "Object does not exist");
        repo.branches[branch] = { ...commit };
        return Response.json({ ref: sent.ref }, { status: 201 });
      }
      default:
        return assert.fail(`GitHub's fake has no answer for ${method} ${kind}/${rest}`);
    }
  }

  return answer;
}
