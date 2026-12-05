import { readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const organization = process.env.GITHUB_ORG || "SORA-AI-COL";
const includePrivate = process.argv.includes("--include-private");
const readmePath = fileURLToPath(new URL("../README.md", import.meta.url));
const startMarker = "<!-- REPOSITORIES:START -->";
const endMarker = "<!-- REPOSITORIES:END -->";

function getGitHubToken() {
  const environmentToken = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (environmentToken) return environmentToken;

  try {
    return execFileSync("gh", ["auth", "token"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

async function fetchRepositories() {
  const repositories = [];
  const token = getGitHubToken();

  if (includePrivate && !token) {
    throw new Error(
      "Private repositories require authentication. Sign in with `gh auth login` or set GH_TOKEN.",
    );
  }

  for (let page = 1; ; page += 1) {
    const url = new URL(`https://api.github.com/orgs/${encodeURIComponent(organization)}/repos`);
    url.search = new URLSearchParams({
      type: includePrivate ? "all" : "public",
      sort: "updated",
      direction: "desc",
      per_page: "100",
      page: String(page),
    });

    const headers = {
      Accept: "application/vnd.github+json",
      "User-Agent": "soracore-profile-readme",
      "X-GitHub-Api-Version": "2022-11-28",
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    const response = await fetch(url, { headers });
    if (!response.ok) {
      throw new Error(`GitHub API returned ${response.status}: ${await response.text()}`);
    }

    const pageRepositories = await response.json();
    if (!Array.isArray(pageRepositories)) {
      throw new Error("GitHub API returned an unexpected repository list.");
    }

    repositories.push(...pageRepositories);
    if (pageRepositories.length < 100) break;
  }

  return repositories;
}

function renderRepository(repository) {
  const name = String(repository.name).replace(/[\[\]]/g, "\\$&");
  const description = String(repository.description || "").replace(/[\r\n|]/g, " ").trim();
  const language = repository.language ? ` · \`${repository.language}\`` : "";
  const summary = description ? ` — ${description}` : "";

  return `- [${name}](${repository.html_url})${summary}${language}`;
}

const repositories = await fetchRepositories();
const repositoryList = repositories.length
  ? repositories.map(renderRepository).join("\n")
  : "No se encontraron repositorios para esta ejecución.";
const readme = await readFile(readmePath, "utf8");
const startIndex = readme.indexOf(startMarker);
const endIndex = readme.indexOf(endMarker);

if (startIndex === -1 || endIndex === -1 || endIndex < startIndex) {
  throw new Error("Could not find the repository list markers in README.md.");
}

const updatedReadme = [
  readme.slice(0, startIndex + startMarker.length),
  repositoryList,
  readme.slice(endIndex),
].join("\n");

if (updatedReadme !== readme) {
  await writeFile(readmePath, updatedReadme);
  const visibility = includePrivate ? "accessible repositories" : "public repositories";
  console.log(`Updated the README with ${repositories.length} ${visibility} from ${organization}.`);
} else {
  console.log("The README repository list is already up to date.");
}