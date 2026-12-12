# GitHub Discovery Automation

An automated Google Apps Script pipeline that finds new AI-related GitHub repositories, evaluates their source code with Gemini, and delivers detailed reports to Google Drive and your inbox every 2 days.

## What it does

1. **Discovers** recently created or updated repositories across AI topics (ML, LLMs, agents, computer vision, MLOps and more) using the GitHub Search API.
2. **Filters** candidates by description quality, topic relevance and recent activity.
3. **Evaluates** each shortlisted repository with Gemini, using the README and real source files, dependency files and configuration files.
4. **Ranks** results with a weighted score covering innovation, usefulness, learning value, technical depth and original-project potential. Repositories where little source code was inspected are penalised.
5. **Selects the top 3**, skipping near-duplicate ideas and weak candidates.
6. **Generates a Google Docs report** for each selected repository and saves it to an organised Drive folder.
7. **Emails a summary** with links to all three reports.

## Report contents

Each report covers: project overview, how it works, technology stack, architecture and key features, source-code findings, practical applications, datasets and training, prerequisites and hardware, difficulty, limitations, learning outcomes, original project ideas and an implementation roadmap.

## Drive structure

```
GitHub Discovery/
├── Repository Reports/
│   └── YYYY-MM-DD/
│       ├── Project 1/
│       ├── Project 2/
│       └── Project 3/
├── Discovery History/
└── Automation Logs/
```

## Reliability features

- Retries with backoff for temporary Gemini API errors
- Previously evaluated repositories are never evaluated again
- Progress is saved after each evaluation, so completed work survives a failure
- A script lock prevents overlapping runs
- Per-run evaluation cap and time guard for Apps Script limits
- Every run writes a JSON log to Drive

## Setup

1. Create a new project at [script.google.com](https://script.google.com).
2. Copy `src/Code.gs` and `src/appsscript.json` into it. Turn on "Show appsscript.json manifest file" in Project Settings.
3. Set the project time zone to your own (for example `Asia/Kolkata`).
4. Add these **Script Properties** under Project Settings:

   | Property | Required | Description |
   |---|---|---|
   | `GITHUB_TOKEN` | Yes | GitHub token with read access to public repositories |
   | `GEMINI_API_KEY` | Yes | Key from Google AI Studio |
   | `NOTIFY_EMAIL` | No | Where to send reports (defaults to your own account) |

5. Run `initializeDriveStructure()` once to create the Drive folders. Approve the permission prompts.
6. Run `runDiscoveryPipeline()` manually to test.
7. Run `installDiscoveryTrigger()` once to schedule it every 2 days at about 9 AM.

## Security

Never put API keys in the code. Use Script Properties only. Use a read-only GitHub token.

## Limitations

- Gemini analyses a limited number of files per repository, so findings are only as complete as the files inspected.
- Apps Script has execution time limits, so each run evaluates a capped number of repositories.
- Evaluations are AI-generated and should be treated as a starting point, not a verdict.

## License

MIT