function getRepositoryDetails(owner, repoName) {
  const token = PropertiesService
    .getScriptProperties()
    .getProperty("GITHUB_TOKEN");

  if (!token) {
    throw new Error("GitHub token missing.");
  }

  const baseUrl = "https://api.github.com/repos/" +
    encodeURIComponent(owner) + "/" +
    encodeURIComponent(repoName);

  const options = {
    method: "get",
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    },
    muteHttpExceptions: true
  };

  // Fetch repository metadata
  const repoResponse = UrlFetchApp.fetch(baseUrl, options);

  if (repoResponse.getResponseCode() !== 200) {
    throw new Error(
      "Repository request failed: " +
      repoResponse.getContentText()
    );
  }

  const repository = JSON.parse(repoResponse.getContentText());

  // Fetch repository README
  const readmeUrl = baseUrl + "/readme";
  const readmeResponse = UrlFetchApp.fetch(readmeUrl, options);

  let readmeText = "README not available.";

  if (readmeResponse.getResponseCode() === 200) {
    const readmeData = JSON.parse(readmeResponse.getContentText());

    if (readmeData.encoding === "base64") {
      readmeText = Utilities.newBlob(
        Utilities.base64Decode(readmeData.content)
      ).getDataAsString();
    }
  }

  // Return structured repository information
  return {
    name: repository.full_name,
    description: repository.description,
    url: repository.html_url,
    defaultBranch: repository.default_branch || "main",
    stars: repository.stargazers_count,
    forks: repository.forks_count,
    language: repository.language,
    createdAt: repository.created_at,
    updatedAt: repository.updated_at,
    topics: repository.topics || [],
    license: repository.license
      ? repository.license.spdx_id
      : "Not specified",
    readme: readmeText.substring(0, 12000)
  };
}

function discoverCandidateRepositories() {

  const token = PropertiesService
    .getScriptProperties()
    .getProperty("GITHUB_TOKEN");

  if (!token) {
    throw new Error("GitHub token missing.");
  }

  const cutoff = new Date(
    Date.now() - 48 * 60 * 60 * 1000
  );

  const sinceDate = cutoff.toISOString().split("T")[0];

  // AI ecosystem discovery categories
  const categories = [
    { name: "Machine Learning", topic: "machine-learning" },
    { name: "Deep Learning", topic: "deep-learning" },
    { name: "Generative AI", topic: "generative-ai" },
    { name: "AI Agents", topic: "ai-agents" },
    { name: "Model Training and Fine-tuning", topic: "fine-tuning" },
    { name: "Data Engineering", topic: "data-engineering" },
    { name: "Computer Vision", topic: "computer-vision" },
    { name: "NLP and Language Models", topic: "natural-language-processing" },
    { name: "MLOps", topic: "mlops" },
    { name: "AI Applications and Automation", topic: "ai-automation" }
  ];

  const repositories = new Map();

  categories.forEach(category => {

    const queries = [
      `topic:${category.topic} created:>=${sinceDate}`,
      `topic:${category.topic} pushed:>=${sinceDate}`
    ];

    queries.forEach(query => {

      const url =
        "https://api.github.com/search/repositories?" +
        "q=" + encodeURIComponent(query) +
        "&sort=stars&order=desc&per_page=15";

      const response = UrlFetchApp.fetch(url, {
        method: "get",
        headers: {
          Authorization: "Bearer " + token,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28"
        },
        muteHttpExceptions: true
      });

      const status = response.getResponseCode();

      if (status !== 200) {
        Logger.log(
          "Search failed: " + query +
          " | HTTP " + status
        );

        Logger.log(response.getContentText());

        Utilities.sleep(1200);
        return;
      }

      const data = JSON.parse(
        response.getContentText()
      );

      data.items.forEach(repo => {

        const createdAt = new Date(repo.created_at);

        const pushedAt = repo.pushed_at
          ? new Date(repo.pushed_at)
          : null;

        const isRecent =
          createdAt >= cutoff ||
          (pushedAt && pushedAt >= cutoff);

        if (
          !isRecent ||
          repo.archived ||
          repo.disabled
        ) {
          return;
        }

        if (!repositories.has(repo.full_name)) {

          repositories.set(repo.full_name, {

            name: repo.full_name,
            description: repo.description,
            url: repo.html_url,
            stars: repo.stargazers_count,
            forks: repo.forks_count,
            language: repo.language,
            createdAt: repo.created_at,
            pushedAt: repo.pushed_at,
            topics: repo.topics || [],
            discoveredCategory: category.name

          });

        }

      });

      Utilities.sleep(1200);

    });

  });

const candidates = Array.from(
  repositories.values()
);

// Prioritize recently created repositories.
// Use recent pushes as a secondary ranking signal.
candidates.sort((a, b) => {

  const createdA = new Date(a.createdAt).getTime();
  const createdB = new Date(b.createdAt).getTime();

  if (createdA !== createdB) {
    return createdB - createdA;
  }

  const pushedA = new Date(a.pushedAt).getTime();
  const pushedB = new Date(b.pushedAt).getTime();

  return pushedB - pushedA;

});

  Logger.log("================================");
  Logger.log("GITHUB DISCOVERY RESULTS");
  Logger.log("================================");

  Logger.log("Discovery window: Last 48 hours");
  Logger.log("Categories searched: " + categories.length);
  Logger.log("Unique candidates: " + candidates.length);

  candidates.slice(0, 20).forEach((repo, index) => {

    Logger.log("--------------------------------");
    Logger.log("Project: " + (index + 1));
    Logger.log("Name: " + repo.name);
    Logger.log("Description: " + repo.description);
    Logger.log("Language: " + repo.language);
    Logger.log("Stars: " + repo.stars);
    Logger.log("Category: " + repo.discoveredCategory);
    Logger.log("URL: " + repo.url);
    Logger.log("Created: " + repo.createdAt);
    Logger.log("Last Push: " + repo.pushedAt);

  });

  Logger.log("================================");

  return candidates;
}

function analyzeRepositoryWithGemini(owner, repoName) {

  // ==========================================
  // STEP 1: GET REPOSITORY INFORMATION
  // ==========================================

  const repo = getRepositoryDetails(owner, repoName);

  if (!repo || !repo.readme) {
    throw new Error("Repository information or README missing.");
  }

  const apiKey = PropertiesService
    .getScriptProperties()
    .getProperty("GEMINI_API_KEY");

  const githubToken = PropertiesService
    .getScriptProperties()
    .getProperty("GITHUB_TOKEN");

  if (!apiKey || !githubToken) {
    throw new Error("API keys missing from Script Properties.");
  }

  const headers = {
    "Authorization": "Bearer " + githubToken,
    "Accept": "application/vnd.github+json"
  };


  // ==========================================
  // STEP 2: GET REPOSITORY FILE TREE
  // ==========================================

  const githubBaseUrl = "https://api.github.com";
  const treeUrl =
    githubBaseUrl +
    "/repos/" +
    encodeURIComponent(owner) + "/" + encodeURIComponent(repoName) +
    "/git/trees/" +
    encodeURIComponent(repo.defaultBranch || "main") +
    "?recursive=1";

  const treeResponse = UrlFetchApp.fetch(treeUrl, {
    method: "get",
    headers: headers,
    muteHttpExceptions: true
  });

  if (treeResponse.getResponseCode() !== 200) {
    throw new Error(
      "Unable to retrieve repository structure: " +
      treeResponse.getContentText()
    );
  }

  const treeData = JSON.parse(treeResponse.getContentText());

  const allFiles = (treeData.tree || [])
    .filter(item => item.type === "blob")
    .map(item => item.path);


  // ==========================================
  // STEP 3: IDENTIFY IMPORTANT FILES
  // ==========================================

  const dependencyFiles = allFiles.filter(path =>
    /(^|\/)(requirements[^/]*\.txt|pyproject\.toml|package\.json|Pipfile|environment\.yml|environment\.yaml|Cargo\.toml|go\.mod|pom\.xml|build\.gradle|composer\.json)$/i.test(path)
  );

  const configFiles = allFiles.filter(path =>
    /(^|\/)(Dockerfile|docker-compose\.yml|Makefile|\.env\.example|\.gitignore)$/i.test(path)
  );

  const sourceFiles = allFiles.filter(path =>
    /\.(py|js|jsx|ts|tsx|java|cpp|c|go|rs|php|ipynb)$/i.test(path)
  );

  // Prioritize files that reveal the main implementation.
  const priorityFiles = sourceFiles.filter(path =>
    /(^|\/)(main|app|index|server|train|model|pipeline|api|run)\.(py|js|jsx|ts|tsx|java|go|rs)$/i.test(path)
  );

  let selectedFiles = [];

  // First select dependency and configuration files.
  selectedFiles = selectedFiles.concat(
    dependencyFiles.slice(0, 3)
  );

  selectedFiles = selectedFiles.concat(
    configFiles.slice(0, 2)
  );

  // Then select important source files.
  selectedFiles = selectedFiles.concat(
    priorityFiles.slice(0, 4)
  );

  // Add other source files if slots remain.
  selectedFiles = selectedFiles.concat(
    sourceFiles.slice(0, 10)
  );

  // Remove duplicates and limit source inspection.
  selectedFiles = [...new Set(selectedFiles)].slice(0, 5);


  // ==========================================
  // STEP 4: FETCH ACTUAL FILE CONTENT
  // ==========================================

  const sourceEvidence = [];

  for (const filePath of selectedFiles) {

    const fileUrl =
      githubBaseUrl +
      "/repos/" +
      encodeURIComponent(owner) + "/" + encodeURIComponent(repoName) +
      "/contents/" +
      filePath.split("/").map(encodeURIComponent).join("/");

    try {

      const fileResponse = UrlFetchApp.fetch(fileUrl, {
        method: "get",
        headers: headers,
        muteHttpExceptions: true
      });

      if (fileResponse.getResponseCode() !== 200) {
        continue;
      }

      const fileData = JSON.parse(fileResponse.getContentText());

      if (!fileData.content || fileData.encoding !== "base64") {
        continue;
      }

      const decoded = Utilities
        .newBlob(
          Utilities.base64Decode(fileData.content)
        )
        .getDataAsString();

      sourceEvidence.push({
        file: filePath,
        content: decoded.substring(0, 4000)
      });

    } catch (error) {

      Logger.log(
        "Could not inspect file: " + filePath
      );

    }
  }


  // ==========================================
  // STEP 5: PREPARE REPOSITORY EVIDENCE
  // ==========================================

  const repositoryEvidence = {

    repository: repo.name,
    description: repo.description,
    url: repo.url,
    language: repo.language,
    stars: repo.stars,
    forks: repo.forks,
    topics: repo.topics,
    license: repo.license,

    totalFiles: allFiles.length,

    dependencyFiles: dependencyFiles,
    configurationFiles: configFiles,

    sourceFileCount: sourceFiles.length,

    inspectedSourceFiles: sourceEvidence,

    fileStructure: allFiles.slice(0, 100),

    treeTruncated: treeData.truncated

  };


  // ==========================================
  // STEP 6: PREPARE GEMINI PROMPT
  // ==========================================

  const prompt = `

You are an expert AI engineering mentor, software architect,
open-source researcher and practical project evaluator.

Your task is to discover interesting GitHub repositories
that can inspire developers to understand technologies,
learn engineering concepts and build ORIGINAL projects.

IMPORTANT CONTEXT:

We are NOT trying to copy or clone the exact repository.

We want to discover interesting ideas, understand their
technical implementation and explore how those ideas
could inspire a different and original project.

Evaluate the repository from the perspective of a
beginner/intermediate computer science student interested in:

- Artificial Intelligence
- Machine Learning
- Generative AI
- AI Agents
- RAG
- Model Training and Fine-tuning
- Data Engineering
- Natural Language Processing
- Computer Vision
- AI Automation
- Software Development
- Other interesting engineering technologies

Do not restrict your evaluation to these topics.

========================================
REPOSITORY INFORMATION
========================================

${JSON.stringify(repositoryEvidence, null, 2)}

========================================
README CONTENT
========================================

${repo.readme.substring(0, 12000)}

========================================
EVIDENCE FROM ACTUAL SOURCE FILES
========================================

${JSON.stringify(sourceEvidence, null, 2)}

========================================
EVALUATION REQUIREMENTS
========================================

1. Explain the actual problem the repository addresses.

2. Explain what the project does and how it works.

3. Identify the technologies and frameworks used.

4. Identify important features supported by the available evidence.

5. Examine the source code and explain what it actually implements.

6. Evaluate documentation quality.

7. Evaluate reproducibility and setup complexity.

8. Estimate difficulty:
   Beginner, Intermediate or Advanced.

9. Identify prerequisites.

10. Identify datasets and model-training requirements, if applicable.

11. Estimate hardware requirements.

12. Identify practical applications.

13. Suggest what we can learn by studying this repository.

14. Explain how its ideas could inspire an ORIGINAL project.

15. Suggest three possible original project directions,
    where appropriate.

16. Identify limitations, missing information and technical risks.

17. Provide a practical learning roadmap.

========================================
IMPORTANT EVALUATION RULES
========================================

- Do not invent technologies, features or datasets.
- Distinguish README claims from verified source-code evidence.
- Do not assume that every documented feature is implemented.
- Do not claim that tests pass unless test results are provided.
- Do not claim that an application runs successfully unless verified.
- If information is unavailable, write "Not verified" or "Not specified".
- Do not judge quality using GitHub stars alone.
- Consider innovation, learning value and practical usefulness.
- Do not automatically reject advanced projects.
- Consider whether a smaller original implementation is achievable.
- Do not recommend copying or cloning the repository.
- Explain how its underlying ideas can be applied differently.
- If the repository tree is truncated, mention that limitation.
- If only a few source files were inspected, acknowledge that.

========================================
SCORING
========================================

Give each criterion a score from 1 to 10:

- Innovation and idea quality
- Practical usefulness
- Learning value
- Technical depth
- Documentation quality
- Reproducibility
- Original project potential
- Beginner/intermediate suitability

Calculate an overall score out of 10.

The overall score should reflect all eight criteria.

RECOMMENDATION:

SELECT:
Interesting, useful and worth including in our discovery collection.

REJECT:
Low-value, poorly documented, impractical or insufficiently
interesting for our discovery goals.

Do not select a project merely because it has many stars
or an impressive README.

========================================
RESPONSE FORMAT
========================================

Return valid JSON only.

Use this exact structure:

{
  "project_name": "",
  "problem_statement": "",
  "project_overview": "",
  "how_it_works": "",
  "technology_stack": [],
  "key_features": [],
  "practical_applications": [],
  "documentation_quality": "",
  "source_code_analysis": "",
  "datasets_and_training": "",
  "prerequisites": [],
  "hardware_requirements": "",
  "difficulty": "",
  "reproducibility": "",
  "learning_outcomes": [],
  "inspiration_opportunities": [],
  "original_project_ideas": [],
  "implementation_roadmap": [],
  "limitations": [],
  "evidence_and_confidence": "",
  "scores": {
    "innovation": 0,
    "practical_usefulness": 0,
    "learning_value": 0,
    "technical_depth": 0,
    "documentation_quality": 0,
    "reproducibility": 0,
    "original_project_potential": 0,
    "beginner_suitability": 0,
    "overall": 0
  },
  "recommendation": "SELECT or REJECT",
  "recommendation_reason": ""
}

`;


  // ==========================================
  // STEP 7: CALL GEMINI
  // ==========================================

  const model = "gemini-3.5-flash-lite";
  const geminiBaseUrl = "https://generativelanguage.googleapis.com";
  const geminiEndpoint = "/v1beta/models/" + model + ":generateContent";
  const url = geminiBaseUrl + geminiEndpoint;

  const payload = {

    contents: [
      {
        parts: [
          {
            text: prompt
          }
        ]
      }
    ],

    generationConfig: {
      temperature: 0.2,
      responseMimeType: "application/json"
    }

  };

  // ==========================================
// CALL GEMINI WITH AUTOMATIC RETRIES
// ==========================================

let response;
  let status = null;
const maxRetries = 3;

for (let attempt = 1; attempt <= maxRetries; attempt++) {

  Logger.log(
    "Gemini API attempt " + attempt + "/" + maxRetries
  );

  response = UrlFetchApp.fetch(url, {

    method: "post",

    contentType: "application/json",

    headers: {
      "x-goog-api-key": apiKey
    },

    payload: JSON.stringify(payload),

    muteHttpExceptions: true

  });

  status = response.getResponseCode();

  // Successful response
  if (status === 200) {
    break;
  }

  // Retry temporary errors only
  if ([429, 500, 502, 503, 504].includes(status)) {

    if (attempt < maxRetries) {

        const retryAfterHeader = response.getHeaders()["Retry-After"];
        const waitTime = retryAfterHeader
          ? Number(retryAfterHeader) * 1000
          : attempt * 5000;

      Logger.log(
        "Temporary Gemini error: " + status +
        ". Retrying in " + waitTime / 1000 + " seconds."
      );

      Utilities.sleep(waitTime);

    }

  } else {

    throw new Error(
        "Gemini API error (" + status + "): " + response.getContentText()
    );

  }

}

// Final failure
if (status !== 200) {

  throw new Error(
    "Gemini API failed after " +
    maxRetries +
    " attempts. Last response: " +
    response.getContentText()
  );

}


  // ==========================================
  // STEP 8: PARSE GEMINI RESPONSE
  // ==========================================

  const result = JSON.parse(
    response.getContentText()
  );

  if (
    !result.candidates ||
    !result.candidates[0] ||
    !result.candidates[0].content ||
    !result.candidates[0].content.parts
  ) {
    throw new Error("Invalid Gemini response.");
  }

  const analysisText =
    result.candidates[0].content.parts
      .map(part => part.text || "")
      .join("");

  const analysis = JSON.parse(analysisText);

  analysis._meta = {
    owner: owner,
    repoName: repoName,
    fullName: repo.name,
    url: repo.url,
    stars: repo.stars,
    language: repo.language,
    totalFiles: allFiles.length,
    sourceFilesInspected: sourceEvidence.length,
    inspectedFilePaths: sourceEvidence.map(item => item.file),
    treeTruncated: Boolean(treeData.truncated),
    evaluatedAt: new Date().toISOString()
  };


  // ==========================================
  // STEP 9: LOG RESULTS
  // ==========================================

  Logger.log("========== GEMINI EVALUATION ==========");

  Logger.log(
    "Repository: " + owner + "/" + repoName
  );

  Logger.log(
    "Files in repository: " + allFiles.length
  );

  Logger.log(
    "Source files inspected: " + sourceEvidence.length
  );

  Logger.log(
    "Recommendation: " + analysis.recommendation
  );

  Logger.log(
    "Overall score: " + analysis.scores.overall + "/10"
  );

  Logger.log(
    JSON.stringify(analysis, null, 2)
  );

  Logger.log("=======================================");

  return analysis;

}

function filterAndRankRepositories(repositories) {
  const rankedRepositories = [];
  const rejectedRepositories = [];

  const now = Date.now();
  const HOURS_48 = 48 * 60 * 60 * 1000;

  const relevantTopics = [
    "machine-learning",
    "deep-learning",
    "generative-ai",
    "ai-agents",
    "fine-tuning",
    "data-engineering",
    "computer-vision",
    "natural-language-processing",
    "mlops",
    "ai-automation",
    "rag",
    "llm",
    "llm-training",
    "data-science",
    "model-training",
    "artificial-intelligence"
  ];

  const practicalKeywords = [
    "build",
    "tool",
    "platform",
    "assistant",
    "automation",
    "pipeline",
    "application",
    "app",
    "system",
    "workflow",
    "dashboard",
    "model",
    "training",
    "detection",
    "prediction",
    "analysis",
    "search",
    "chatbot",
    "agent",
    "engine"
  ];

  const genericPatterns = [
    /^work in progress[:\s-]*/i,
    /^wip[:\s-]*/i,
    /^test repository$/i,
    /^initial commit$/i,
    /^hello world$/i
  ];

  repositories.forEach(repo => {
    let score = 0;
    const reasons = [];

    const description = (repo.description || "").trim();
    const topics = repo.topics || [];
    const name = (repo.name || "").toLowerCase();

    // 1. Basic quality checks

    if (!repo.name || !repo.url || description.length < 35) {
      rejectedRepositories.push({
        name: repo.name || "Unknown",
        reason: "Missing information or weak description"
      });
      return;
    }

    if (genericPatterns.some(pattern => pattern.test(description))) {
      rejectedRepositories.push({
        name: repo.name,
        reason: "Generic repository description"
      });
      return;
    }

    // 2. Creation date

    const createdAt = repo.createdAt
      ? new Date(repo.createdAt).getTime()
      : NaN;

    const pushedAt = repo.pushedAt
      ? new Date(repo.pushedAt).getTime()
      : NaN;

    const createdRecently =
      !isNaN(createdAt) &&
      now - createdAt <= HOURS_48 &&
      now >= createdAt;

    const updatedRecently =
      !isNaN(pushedAt) &&
      now - pushedAt <= HOURS_48 &&
      now >= pushedAt;

    if (!createdRecently && !updatedRecently) {
      rejectedRepositories.push({
        name: repo.name,
        reason: "No creation or update activity in the last 48 hours"
      });
      return;
    }

    if (createdRecently) {
      score += 25;
      reasons.push("Created within 48 hours");
    } else {
      score += 8;
      reasons.push("Existing repository with recent activity");
    }

    if (updatedRecently) {
      score += 10;
      reasons.push("Recently updated");
    }

    // 3. Description quality

    if (description.length >= 150) {
      score += 15;
      reasons.push("Detailed project description");
    } else if (description.length >= 80) {
      score += 10;
      reasons.push("Good project description");
    } else {
      score += 5;
    }

    // 4. Relevant topics

    const matchingTopics = topics.filter(topic =>
      relevantTopics.includes(topic.toLowerCase())
    );

    if (matchingTopics.length > 0) {
      score += Math.min(matchingTopics.length * 5, 20);
      reasons.push("Relevant topics: " + matchingTopics.join(", "));
    }

    // 5. Practical project indicators

    const searchableText =
      (description + " " + name).toLowerCase();

    const matchingKeywords = practicalKeywords.filter(keyword =>
      searchableText.includes(keyword)
    );

    if (matchingKeywords.length > 0) {
      score += Math.min(matchingKeywords.length * 2, 12);
      reasons.push(
        "Practical indicators: " + matchingKeywords.join(", ")
      );
    }

    // 6. Programming language

    if (repo.language) {
      score += 5;
      reasons.push("Programming language identified");
    }

    // 7. Discovery category

    if (repo.discoveredCategory) {
      score += 3;
    }

    // 8. Popularity: weak signal only

    if (repo.stars >= 1 && repo.stars <= 500) {
      score += 3;
    } else if (repo.stars > 500 && repo.stars <= 2000) {
      score += 1;
    } else if (repo.stars > 10000) {
      score -= 8;
      reasons.push("Very established repository");
    }

    if (repo.forks >= 1 && repo.forks <= 100) {
      score += 1;
    }

    // 9. Exclude repetitive vendor-specific examples

    if (
      /faceonlive|sdk integration sample|sample integration/i.test(
        description
      )
    ) {
      rejectedRepositories.push({
        name: repo.name,
        reason: "Vendor-specific integration example"
      });
      return;
    }

    // 10. Minimum quality threshold

    if (score < 35) {
      rejectedRepositories.push({
        name: repo.name,
        reason: "Below quality threshold: " + score
      });
      return;
    }

    rankedRepositories.push({
      name: repo.name,
      description: description,
      url: repo.url,
      language: repo.language,
      stars: repo.stars,
      forks: repo.forks,
      topics: topics,
      createdAt: repo.createdAt,
      pushedAt: repo.pushedAt,
      category: repo.discoveredCategory,
      score: score,
      reasons: reasons
    });
  });

  // Rank candidates

  rankedRepositories.sort((a, b) => b.score - a.score);

  // Keep only the top 40 for deeper Gemini evaluation

  const shortlist = rankedRepositories.slice(0, 40);

  Logger.log("========== FILTERING RESULTS ==========");
  Logger.log("Repositories received: " + repositories.length);
  Logger.log("Repositories passed quality checks: " + rankedRepositories.length);
  Logger.log("Repositories rejected: " + rejectedRepositories.length);
  Logger.log("Final Gemini shortlist: " + shortlist.length);

  Logger.log("========== TOP CANDIDATES ==========");

  shortlist.forEach((repo, index) => {
    Logger.log(
      (index + 1) + ". " + repo.name +
      " | Score: " + repo.score +
      " | Stars: " + repo.stars +
      " | Created: " + repo.createdAt +
      " | Category: " + repo.category
    );
  });

  Logger.log("========== REJECTION SUMMARY ==========");

  rejectedRepositories.slice(0, 30).forEach(repo => {
    Logger.log(repo.name + " | " + repo.reason);
  });

  return shortlist;
}

// ============================================================
// PHASE 2 - PHASE 5: SELECTION, PIPELINE, DOCS & DRIVE
// ============================================================

const PIPELINE_CONFIG = {
  ROOT_FOLDER_NAME: "GitHub Discovery",
  REPORTS_FOLDER_NAME: "Repository Reports",
  HISTORY_FOLDER_NAME: "Discovery History",
  LOGS_FOLDER_NAME: "Automation Logs",
  EVALUATED_HISTORY_FILE: "evaluated_repositories.json",
  MAX_EVALUATIONS_PER_RUN: 8,
  MAX_EXECUTION_MS: 240000,
  MIN_OVERALL_SCORE: 6.5,
  MIN_WEIGHTED_SCORE: 6.5,
  SIMILARITY_THRESHOLD: 0.55,
  TOP_SELECTION_COUNT: 3
};

/**
 * Ensures the GitHub Discovery Drive folder hierarchy exists and stores folder IDs in Script Properties.
 * @returns {Object} Folder references and IDs for root, reports, history, and logs.
 */
function initializeDriveStructure() {
  const props = PropertiesService.getScriptProperties();

  const rootFolder = getOrCreateRootFolder_(PIPELINE_CONFIG.ROOT_FOLDER_NAME, props.getProperty("DRIVE_ROOT_FOLDER_ID"));
  const reportsFolder = getOrCreateChildFolder_(rootFolder, PIPELINE_CONFIG.REPORTS_FOLDER_NAME, props.getProperty("DRIVE_REPORTS_FOLDER_ID"));
  const historyFolder = getOrCreateChildFolder_(rootFolder, PIPELINE_CONFIG.HISTORY_FOLDER_NAME, props.getProperty("DRIVE_HISTORY_FOLDER_ID"));
  const logsFolder = getOrCreateChildFolder_(rootFolder, PIPELINE_CONFIG.LOGS_FOLDER_NAME, props.getProperty("DRIVE_LOGS_FOLDER_ID"));

  props.setProperties({
    DRIVE_ROOT_FOLDER_ID: rootFolder.getId(),
    DRIVE_REPORTS_FOLDER_ID: reportsFolder.getId(),
    DRIVE_HISTORY_FOLDER_ID: historyFolder.getId(),
    DRIVE_LOGS_FOLDER_ID: logsFolder.getId()
  });

  console.log("Drive folder structure initialized. Root ID: " + rootFolder.getId());

  return {
    rootFolder: rootFolder,
    reportsFolder: reportsFolder,
    historyFolder: historyFolder,
    logsFolder: logsFolder
  };
}

/**
 * Runs the end-to-end discovery pipeline: discover, filter, evaluate, rank, select top 3,
 * generate Google Docs reports, and save history and execution logs in Google Drive.
 * Uses LockService to prevent overlapping executions.
 * @returns {Object} Summary of the pipeline run.
 */
function runDiscoveryPipeline() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    console.warn("Discovery pipeline is already running. Skipping overlapping execution.");
    return { skipped: true, reason: "Lock already held by another execution." };
  }

  try {
  const startTime = Date.now();
  const dateStamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
  const runLog = {
    runDate: dateStamp,
    startedAt: new Date(startTime).toISOString(),
    discoveredCount: 0,
    shortlistCount: 0,
    skippedPreviouslyEvaluated: 0,
    evaluatedCount: 0,
    selectedRepositories: [],
    generatedReports: [],
    errors: [],
    stoppedEarlyReason: null
  };

  const folders = initializeDriveStructure();
  const historyStore = loadEvaluatedHistory_(folders.historyFolder);

  try {
    console.log("Step 1: Discovering candidate repositories...");
    const discovered = discoverCandidateRepositories();
    runLog.discoveredCount = discovered.length;

    console.log("Step 2: Filtering and shortlisting candidates...");
    const shortlist = filterAndRankRepositories(discovered);
    runLog.shortlistCount = shortlist.length;

    const evaluatedResults = [];
    let evaluationsThisRun = 0;

    console.log("Step 3: Evaluating new shortlisted candidates with Gemini...");
    for (let i = 0; i < shortlist.length; i++) {
      const candidate = shortlist[i];

      if (historyStore.evaluated[candidate.name]) {
        runLog.skippedPreviouslyEvaluated++;
        continue;
      }

      if (evaluationsThisRun >= PIPELINE_CONFIG.MAX_EVALUATIONS_PER_RUN) {
        runLog.stoppedEarlyReason = "Reached per-run evaluation cap (" + PIPELINE_CONFIG.MAX_EVALUATIONS_PER_RUN + ").";
        console.warn(runLog.stoppedEarlyReason);
        break;
      }

      if (Date.now() - startTime > PIPELINE_CONFIG.MAX_EXECUTION_MS) {
        runLog.stoppedEarlyReason = "Approaching Apps Script execution time limit.";
        console.warn(runLog.stoppedEarlyReason);
        break;
      }

      const parts = candidate.name.split("/");
      if (parts.length !== 2) {
        continue;
      }

      try {
        const analysis = analyzeRepositoryWithGemini(parts[0], parts[1]);
        evaluatedResults.push({
          candidate: candidate,
          analysis: analysis
        });

        historyStore.evaluated[candidate.name] = {
          evaluatedAt: new Date().toISOString(),
          recommendation: analysis.recommendation,
          overallScore: analysis.scores ? analysis.scores.overall : 0,
          projectName: analysis.project_name || candidate.name
        };

        evaluationsThisRun++;
        runLog.evaluatedCount = evaluationsThisRun;

        // Persist progress incrementally so completed evaluations are not lost on failure.
        saveJsonFileInFolder_(folders.historyFolder, PIPELINE_CONFIG.EVALUATED_HISTORY_FILE, historyStore);
        Utilities.sleep(1000);
      } catch (evalErr) {
        const errMsg = "Evaluation failed for " + candidate.name + ": " + evalErr.message;
        console.error(errMsg);
        runLog.errors.push(errMsg);
      }
    }

    console.log("Step 4 & 5: Ranking and selecting top repositories...");
    const selected = selectTopRepositories(evaluatedResults);
    runLog.selectedRepositories = selected.map(item => ({
      repository: item.candidate.name,
      weightedScore: item.weightedScore,
      overallScore: item.analysis.scores.overall,
      recommendation: item.analysis.recommendation
    }));

    console.log("Step 6: Generating Google Docs reports in Drive...");
    if (selected.length > 0) {
      const dateFolder = getOrCreateChildFolder_(folders.reportsFolder, dateStamp, null);

      selected.forEach((item, index) => {
        const projectFolderName = "Project " + (index + 1);
        const projectFolder = getOrCreateChildFolder_(dateFolder, projectFolderName, null);
        const docUrl = createRepositoryReportDoc(item.analysis, item.candidate, projectFolder);
        runLog.generatedReports.push({
          projectFolder: projectFolderName,
          repository: item.candidate.name,
          reportUrl: docUrl
        });
      });

      try {
        sendDiscoveryNotificationEmail_(selected, runLog.generatedReports, dateStamp);
      } catch (emailErr) {
        const emailErrMsg = "Email notification failed: " + emailErr.message;
        console.error(emailErrMsg);
        runLog.errors.push(emailErrMsg);
      }
    } else {
      console.warn("No repositories met the quality threshold for report generation.");
    }

    saveJsonFileInFolder_(
      folders.historyFolder,
      "discovery_" + dateStamp + ".json",
      {
        date: dateStamp,
        selected: runLog.selectedRepositories,
        evaluated: evaluatedResults.map(item => ({
          name: item.candidate.name,
          recommendation: item.analysis.recommendation,
          scores: item.analysis.scores,
          evidenceAndConfidence: item.analysis.evidence_and_confidence
        }))
      }
    );
  } catch (pipelineErr) {
    console.error("Pipeline error: " + pipelineErr.message);
    runLog.errors.push("Pipeline fatal error: " + pipelineErr.message);
  } finally {
    runLog.finishedAt = new Date().toISOString();
    runLog.durationSeconds = Math.round((Date.now() - startTime) / 1000);

    const logFileName = "log_" + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd_HHmmss") + ".json";
    saveJsonFileInFolder_(folders.logsFolder, logFileName, runLog);
    console.log("Pipeline finished in " + runLog.durationSeconds + "s. Selected: " + runLog.selectedRepositories.length);
  }

  return runLog;
  } finally {
    lock.releaseLock();
}
}

/**
 * Installs an idempotent time-driven trigger to run the discovery pipeline
 * every 2 days around 9 AM IST (using the project's Asia/Kolkata timeZone).
 */
// ⚠️ Deletes existing runDiscoveryPipeline triggers to avoid duplicate runs - verify you don't need any of them.
function installDiscoveryTrigger() {
  const handler = "runDiscoveryPipeline";
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === handler)
    .forEach(t => ScriptApp.deleteTrigger(t));

  ScriptApp.newTrigger(handler)
    .timeBased()
    .everyDays(2)
    .atHour(9)
    .create();

  console.log("Scheduled trigger installed for " + handler + " (every 2 days at ~9 AM IST).");
}

/**
 * Ranks evaluated repositories by weighted technical criteria and evidence quality,
 * filters out weak candidates, and deduplicates similar ideas before selecting up to 3.
 * @param {Array<Object>} evaluatedEntries Array of { candidate, analysis } objects.
 * @returns {Array<Object>} Up to 3 ranked, non-duplicate entries.
 */
function selectTopRepositories(evaluatedEntries) {
  const scored = [];

  evaluatedEntries.forEach(entry => {
    const analysis = entry.analysis;
    if (!analysis || !analysis.scores) {
      return;
    }

    const recommendation = String(analysis.recommendation || "").toUpperCase();
    const s = analysis.scores;
    const overall = Number(s.overall || 0);

    if (recommendation !== "SELECT" || overall < PIPELINE_CONFIG.MIN_OVERALL_SCORE) {
      return;
    }

    const weightedCore =
      (Number(s.innovation || 0) * 0.22) +
      (Number(s.practical_usefulness || 0) * 0.20) +
      (Number(s.learning_value || 0) * 0.18) +
      (Number(s.technical_depth || 0) * 0.18) +
      (Number(s.original_project_potential || 0) * 0.22);

    // Penalize low source-code evidence so README-only hype ranks lower.
    const filesInspected = analysis._meta ? Number(analysis._meta.sourceFilesInspected || 0) : 0;
    const evidenceMultiplier = filesInspected >= 3 ? 1.0 : (filesInspected >= 1 ? 0.92 : 0.8);
    const weightedScore = Number((weightedCore * evidenceMultiplier).toFixed(2));

    if (weightedScore < PIPELINE_CONFIG.MIN_WEIGHTED_SCORE) {
      return;
    }

    scored.push({
      candidate: entry.candidate,
      analysis: analysis,
      weightedScore: weightedScore,
      tokenSet: buildSimilarityTokens_(entry.candidate, analysis)
    });
  });

  scored.sort((a, b) => b.weightedScore - a.weightedScore);

  const selected = [];
  for (let i = 0; i < scored.length; i++) {
    if (selected.length >= PIPELINE_CONFIG.TOP_SELECTION_COUNT) {
      break;
    }

    const current = scored[i];
    const isDuplicateIdea = selected.some(chosen =>
      calculateJaccardSimilarity_(chosen.tokenSet, current.tokenSet) >= PIPELINE_CONFIG.SIMILARITY_THRESHOLD
    );

    if (isDuplicateIdea) {
      console.warn("Skipping similar repository idea: " + current.candidate.name);
      continue;
    }

    selected.push(current);
  }

  return selected;
}

/**
 * Generates a structured Google Docs report for a selected repository inside the target folder.
 * @param {Object} analysis Gemini evaluation JSON object.
 * @param {Object} candidate Candidate metadata object.
 * @param {GoogleAppsScript.Drive.Folder} projectFolder Target Drive folder.
 * @returns {string} URL of the created Google Doc.
 */
function createRepositoryReportDoc(analysis, candidate, projectFolder) {
  const repoTitle = analysis.project_name || candidate.name;
  const doc = DocumentApp.create("Repository Report - " + repoTitle);
  const body = doc.getBody();

  body.appendParagraph("Repository Report: " + repoTitle)
    .setHeading(DocumentApp.ParagraphHeading.HEADING1);

  body.appendParagraph(
    "Repository: " + candidate.name + "\n" +
    "URL: " + candidate.url + "\n" +
    "Language: " + (candidate.language || "Not specified") + " | Stars: " + (candidate.stars || 0) + "\n" +
    "Overall Score: " + (analysis.scores ? analysis.scores.overall : "N/A") + "/10 | Recommendation: " + (analysis.recommendation || "N/A") + "\n" +
    "Evidence & Confidence: " + (analysis.evidence_and_confidence || "Not specified")
  );

  appendDocSection_(body, "1. Project Overview and Problem Statement", [
    analysis.problem_statement,
    analysis.project_overview
  ].filter(Boolean).join("\n\n"));

  appendDocSection_(body, "2. How the Repository Works", analysis.how_it_works);
  appendDocListSection_(body, "3. Technology Stack", analysis.technology_stack);
  appendDocListSection_(body, "4. Architecture and Key Features", analysis.key_features);
  appendDocSection_(body, "5. Important Source-Code Findings", analysis.source_code_analysis);
  appendDocListSection_(body, "6. Practical Applications", analysis.practical_applications);
  appendDocSection_(body, "7. Datasets and Model Training", analysis.datasets_and_training);

  appendDocSection_(body, "8. Prerequisites and Hardware Requirements",
    "Prerequisites:\n" + formatListText_(analysis.prerequisites) +
    "\n\nHardware Requirements:\n" + (analysis.hardware_requirements || "Not specified")
  );

  appendDocSection_(body, "9. Difficulty Level",
    (analysis.difficulty || "Not specified") +
    "\nReproducibility: " + (analysis.reproducibility || "Not specified")
  );

  appendDocListSection_(body, "10. Limitations", analysis.limitations);
  appendDocListSection_(body, "11. What We Can Learn From It", analysis.learning_outcomes);
  appendDocListSection_(body, "12. Opportunities for Original Project Ideas",
    (analysis.inspiration_opportunities || []).concat(analysis.original_project_ideas || [])
  );
  appendDocListSection_(body, "13. Suggested Implementation Roadmap", analysis.implementation_roadmap);

  doc.saveAndClose();

  const file = DriveApp.getFileById(doc.getId());
  file.moveTo(projectFolder);

  return doc.getUrl();
}

/**
 * Sends a single summary email containing details and Google Docs report links
 * for all selected repositories, confirming that the reports are saved in Google Drive.
 * @param {Array<Object>} selected Selected repository entries from selectTopRepositories.
 * @param {Array<Object>} generatedReports Generated report metadata with reportUrl.
 * @param {string} dateStamp Run date string (yyyy-MM-dd).
 */
function sendDiscoveryNotificationEmail_(selected, generatedReports, dateStamp) {
  const recipient = PropertiesService.getScriptProperties().getProperty("NOTIFY_EMAIL") || Session.getEffectiveUser().getEmail();
  if (!recipient) {
    console.warn("Notification email not configured (NOTIFY_EMAIL). Skipping email notification.");
    return;
  }

  const subject = "GitHub Discovery Report (" + dateStamp + ") - Top " + selected.length + " Repositories";

  const plainSections = [
    "Your GitHub Discovery reports for " + dateStamp + " are saved in Google Drive under:",
    PIPELINE_CONFIG.ROOT_FOLDER_NAME + " / " + PIPELINE_CONFIG.REPORTS_FOLDER_NAME + " / " + dateStamp,
    ""
  ];

  const htmlSections = [
    "<p>Your GitHub Discovery reports for <strong>" + escapeHtml_(dateStamp) + "</strong> are saved in Google Drive under <strong>" +
      escapeHtml_(PIPELINE_CONFIG.ROOT_FOLDER_NAME + " / " + PIPELINE_CONFIG.REPORTS_FOLDER_NAME + " / " + dateStamp) +
      "</strong>.</p>",
    "<hr>"
  ];

  selected.forEach((item, index) => {
    const candidate = item.candidate;
    const analysis = item.analysis;
    const reportInfo = generatedReports[index] || {};
    const reportUrl = reportInfo.reportUrl || "Not available";
    const folderLabel = reportInfo.projectFolder || ("Project " + (index + 1));
    const overallScore = analysis.scores ? analysis.scores.overall : "N/A";
    const overview = analysis.project_overview || candidate.description || "No overview available.";

    plainSections.push(
      folderLabel + ": " + candidate.name,
      "GitHub URL: " + candidate.url,
      "Google Docs Report: " + reportUrl,
      "Score: " + overallScore + "/10 (Weighted: " + item.weightedScore + ") | Language: " + (candidate.language || "Not specified") + " | Stars: " + (candidate.stars || 0),
      "Overview: " + overview,
      ""
    );

    htmlSections.push(
      "<h3>" + escapeHtml_(folderLabel + ": " + candidate.name) + "</h3>",
      "<p><strong>Score:</strong> " + escapeHtml_(String(overallScore)) + "/10 (Weighted: " + escapeHtml_(String(item.weightedScore)) + ")" +
        " | <strong>Language:</strong> " + escapeHtml_(candidate.language || "Not specified") +
        " | <strong>Stars:</strong> " + escapeHtml_(String(candidate.stars || 0)) + "</p>",
      "<p>" + escapeHtml_(overview) + "</p>",
      "<p><strong>GitHub Repository:</strong> <a href=\"" + escapeHtml_(candidate.url) + "\">" + escapeHtml_(candidate.url) + "</a><br>" +
        "<strong>Google Docs Report:</strong> <a href=\"" + escapeHtml_(reportUrl) + "\">" + escapeHtml_(reportUrl) + "</a></p>",
      "<hr>"
    );
  });

  GmailApp.sendEmail(recipient, subject, plainSections.join("\n"), {
    htmlBody: htmlSections.join("\n")
  });

  console.log("Notification email sent to " + recipient + " for " + selected.length + " repositories.");
}

function escapeHtml_(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function appendDocSection_(body, heading, text) {
  body.appendParagraph(heading).setHeading(DocumentApp.ParagraphHeading.HEADING2);
  body.appendParagraph(text || "Not specified");
}

function appendDocListSection_(body, heading, items) {
  body.appendParagraph(heading).setHeading(DocumentApp.ParagraphHeading.HEADING2);
  if (!Array.isArray(items) || items.length === 0) {
    body.appendParagraph("Not specified");
    return;
  }
  items.forEach(item => {
    body.appendListItem(String(item)).setGlyphType(DocumentApp.GlyphType.BULLET);
  });
}

function formatListText_(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return "- Not specified";
  }
  return items.map(item => "- " + String(item)).join("\n");
}

function buildSimilarityTokens_(candidate, analysis) {
  const combined = [
    candidate.name || "",
    candidate.description || "",
    analysis.project_name || "",
    analysis.problem_statement || "",
    (analysis.technology_stack || []).join(" ")
  ].join(" ").toLowerCase();

  const tokens = combined
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(word => word.length > 3);

  return new Set(tokens);
}

function calculateJaccardSimilarity_(setA, setB) {
  if (setA.size === 0 || setB.size === 0) {
    return 0;
  }
  let intersection = 0;
  setA.forEach(token => {
    if (setB.has(token)) {
      intersection++;
    }
  });
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function getOrCreateRootFolder_(folderName, savedId) {
  if (savedId) {
    try {
      const existing = DriveApp.getFolderById(savedId);
      if (!existing.isTrashed()) {
        return existing;
      }
    } catch (e) {
      console.warn("Saved root folder ID invalid; searching by name.");
    }
  }
  const matches = DriveApp.getFoldersByName(folderName);
  if (matches.hasNext()) {
    return matches.next();
  }
  return DriveApp.createFolder(folderName);
}

function getOrCreateChildFolder_(parentFolder, folderName, savedId) {
  if (savedId) {
    try {
      const existing = DriveApp.getFolderById(savedId);
      if (!existing.isTrashed()) {
        return existing;
      }
    } catch (e) {
      console.warn("Saved child folder ID invalid for " + folderName + "; searching by name.");
    }
  }
  const matches = parentFolder.getFoldersByName(folderName);
  if (matches.hasNext()) {
    return matches.next();
  }
  return parentFolder.createFolder(folderName);
}

function loadEvaluatedHistory_(historyFolder) {
  const files = historyFolder.getFilesByName(PIPELINE_CONFIG.EVALUATED_HISTORY_FILE);
  if (!files.hasNext()) {
    return { evaluated: {} };
  }
  try {
    const content = files.next().getBlob().getDataAsString();
    const parsed = JSON.parse(content);
    return parsed && parsed.evaluated ? parsed : { evaluated: {} };
  } catch (e) {
    console.warn("Could not parse evaluated history; starting fresh.");
    return { evaluated: {} };
  }
}

function saveJsonFileInFolder_(folder, fileName, data) {
  const jsonContent = JSON.stringify(data, null, 2);
  const files = folder.getFilesByName(fileName);
  if (files.hasNext()) {
    files.next().setContent(jsonContent);
  } else {
    folder.createFile(fileName, jsonContent, MimeType.PLAIN_TEXT);
  }
}
