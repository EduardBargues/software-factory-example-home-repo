---
name: ask-matt-public-videos
description: >-
  Matt Pocock's public YouTube videos and live streams on AI coding, as
  searchable transcripts. Load to answer a question or solve a problem with
  what Matt says in public: Claude Code and coding agents (context windows,
  tokens, plan mode, worktrees, CLAUDE.md, /init), his mattpocock/skills
  (grill-me, grill-with-docs, wayfinder, prototype, handoff, triage, teach,
  to-spec, to-tickets, implement, review, retro), AFK agents and software
  factories (Ralph Wiggum loop), TDD with AI, de-slopping a codebase, the home
  repo, building AI apps (Vercel AI SDK, MCP), and interviews with guests on
  AI-era software fundamentals.
---

# Ask Matt: Public Videos

Matt's public AI videos and streams, as source text under `content/videos/`.
Answer from the **evidence** you read there, cited.

## Method

Run commands from this skill's folder.

0. **Content missing?** If `content/videos/` is empty, run
   `python3 -I scripts/fetch.py` first (needs `yt-dlp`; about 1 hour, rate
   limited; rerun to resume after an HTTP 429).
1. **Search.** `uv run --locked scripts/search.py "<query>"` returns the
   top 10 videos, one chunk each, as `content/<path>:<start>-<end>` with a
   breadcrumb and snippet, ranked by meaning and keywords together.
   - Run 2–3 queries: the user's own words, then the terms Matt would likely
     use (e.g. "dumb zone" for "agent gets worse in long sessions").
   - Broad question ("everything Matt says about X"): `-k 25`.
   - One video only: `--source <slug substring>`.
   - A hit on a video's `notes.md` (its title or chapters) comes with a
     `+ passage:` line: that video's best transcript chunk. Read the passage.
   - The first run after content changes rebuilds the index (~1–2 min).
2. **Read the evidence.** Read a returned line range (`Read` with
   offset/limit) when its snippet is cut mid-thought or you need the exact
   wording. Each video's `notes.md` has its URL, upload date, chapters, and
   description; `transcript.txt` has one sentence per line. Transcripts are
   mostly auto-captions, so names may be mistranscribed ("Wavefinder" for
   Wayfinder). For an exact name or term: `rg -n -i "term" content/`.
3. **Weigh recency.** Matt's advice evolves (e.g. he moved from /grill-me to
   /grill-with-docs for coding). When videos disagree, prefer the newer upload
   date and say which said what.
4. **Answer.** Every claim traces to a passage you read, cited as
   `content/<path>:<line>` plus the video URL. When the content is silent on
   the question, say so plainly.

### When the user brings a problem

When the user describes a situation they are stuck in, rather than asking what
Matt said:

- **Build the rubric first**: restate the problem in Matt's vocabulary,
  search, and write down his criteria for it, each cited. Then analyse the
  user's situation against the rubric only.
- **Search for his remedies**: the decisions he made in similar situations
  and his recommendations, not just definitions.
- **Ask** for missing context only when the remedy depends on it.
- **End with a plan**: concrete next steps, each citing its passage.

`INDEX.md` lists every video with its chapters, for browsing.

## Adding a video

Add its YouTube ID to `videos.txt`, then run `python3 -I scripts/fetch.py`.
It fetches only new IDs, writes `content/videos/<slug>/`, slims transcripts,
and rebuilds `INDEX.md`; the search index rebuilds on the next query.
