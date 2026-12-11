I'll begin by reading the ticket to understand the request.Now I'll explore the codebase to understand the current structure and implementation patterns.I'll search the codebase for these specific items. Let me start by finding the relevant files.Waiting for the Explore agent to complete...

<function_results>
Task notification: Agent (ad9fd7aa2ec355720) completed.
</function_results>Let me read the relevant files directly while waiting for the agent response.Perfect! I've found all the information you requested. Here's a comprehensive summary:

## 1. IssueRef Class Definition

**File:** `/Users/dev/_personal/ai_software_factories/software_factory_repositories/software-factory-example-grill-bot-qa/.sandcastle/worktrees/sandcastle-explore-issue-81/src/grill_bot/models/github.py` (lines 24-34)

```python
@dataclass(frozen=True)
class IssueRef:
    """Locates the GitHub issue a thread is grilling: repo as 'owner/name', plus the number."""

    repo: RepoName
    number: IssueNumber

    @property
    def url(self) -> str:
        """The issue's web URL on GitHub."""
        return f"https://github.com/{self.repo}/issues/{self.number}"
```

**Key points:**
- Frozen dataclass (immutable)
- Two required fields: `repo` and `number`
- One property: `url` that constructs the GitHub issue web URL

## 2. RepoName Type Definition

**File:** Same file (line 9)

```python
RepoName = NewType("RepoName", str)
```

**How it's used:** A nominal type wrapper around `str` to prevent accidentally passing plain strings where repository names should go. Used alongside:
```python
IssueNumber = NewType("IssueNumber", int)
```

## 3. Given/When/Then Test Pattern Examples

**File:** `/Users/dev/_personal/ai_software_factories/software_factory_repositories/software-factory-example-grill-bot-qa/.sandcastle/worktrees/sandcastle-explore-issue-81/tests/test_on_bot_mentioned.py` (lines 9-18)

```python
def test_when_the_first_mention_starts_the_grilling(scenario: Scenario) -> None:
    given.a_pending_grilling_session(scenario, in_thread=THREAD_TS, issue=ISSUE_REF)
    given.claude_will_reply(scenario, "What problem does this solve?")
    when.the_bot_is_mentioned(scenario, in_thread=THREAD_TS, with_answer="let's start")
    then.the_grilling_started(
        scenario,
        "What problem does this solve?",
        in_thread=THREAD_TS,
        with_session_id=SESSION_ID,
    )
```

**DSL pattern:**
- `given.*` methods set up preconditions
- `when.*` methods trigger actions
- `then.*` methods assert outcomes
- All methods take a `Scenario` fixture as the first parameter
- Tense usage: given (future), when (present), then (past)

## 4. DSL Classes and Construction Pattern

**File:** `/Users/dev/_personal/ai_software_factories/software_factory_repositories/software-factory-example-grill-bot-qa/.sandcastle/worktrees/sandcastle-explore-issue-81/tests/dsl.py` (lines 352-354)

The DSL is exposed via three singleton instances:
```python
given = _Given()
when = _When()
then = _Then()
```

**IssueRef instantiation pattern** (from test usage):
```python
ISSUE_REF = IssueRef(repo=RepoName("owner/repo"), number=IssueNumber(42))
```

This demonstrates how the nominal types (`RepoName` and `IssueNumber`) are created from their underlying types (string and int respectively).---

## Request

Add two read-only properties to `IssueRef` that split its repo field (`"owner/name"`) into separate `owner` and `name` properties, with tests in a new test file using the domain scenario DSL.

## Where

- `src/grill_bot/models/github.py:24–34` — `IssueRef` class; add two `@property` methods
- `tests/test_github.py` — new file; add given/when/then scenario tests

## Blast radius

**Small** — purely additive; no existing code changes; repo string split is a simple string operation with no dependencies on other modules.

## Door

**Two-way** — properties can be removed without breaking anything; no breaking changes to the public API.

## Size

**Add properties and tests** — one PR. The implementation is trivial (two string splits), and tests are lightweight DSL scenarios.

## Readiness

**Ready** — clear "what to build" (two properties), concrete acceptance criteria (property access, roundtrip equality, mypy, tests), explicit out-of-scope (no validation), domain language provided, all file paths current.

## Risks / open questions

None. The repo string format is defined and stable; properties never fail (string split always produces two parts or empty strings). Test DSL pattern is established in existing tests.

VERDICT: easy-call — well-scoped, well-formed, ONE small PR, low-risk, two-way door; ready to implement.