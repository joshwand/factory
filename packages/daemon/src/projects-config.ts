import { randomUUID } from "node:crypto";
import { readFile, realpath, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { GLOBAL_CONFIG_FILENAME, ensureFactoryHome } from "@factory/core";
import { isSeq, parseDocument, YAMLSeq } from "yaml";

const PROJECTS_KEY = "projects";

async function normalizeProjectPath(input: string): Promise<string> {
  const resolved = path.resolve(input);
  try {
    return await realpath(resolved);
  } catch {
    return resolved;
  }
}

/** Edits config.yml through the yaml Document API so comments and formatting survive. */
async function editConfig(home: string, edit: (projects: YAMLSeq) => boolean): Promise<boolean> {
  await ensureFactoryHome(home);
  const file = path.join(home, GLOBAL_CONFIG_FILENAME);
  const doc = parseDocument(await readFile(file, "utf8"));
  if (doc.errors.length > 0) throw new Error(`${file} is not valid YAML: ${doc.errors[0]?.message}`);
  let projects = doc.get(PROJECTS_KEY, true);
  if (!isSeq(projects)) {
    projects = new YAMLSeq();
    doc.set(PROJECTS_KEY, projects);
  }
  const changed = edit(projects as YAMLSeq);
  if (changed) {
    const temp = `${file}.${randomUUID()}.tmp`;
    await writeFile(temp, String(doc));
    await rename(temp, file);
  }
  return changed;
}

function indexOfPath(projects: YAMLSeq, target: string): number {
  return projects.items.findIndex((item) => {
    const value = typeof item === "object" && item !== null && "value" in item ? item.value : item;
    return value === target;
  });
}

/** Adds a project path; returns false when it is already listed. */
export async function addProject(home: string, projectPath: string): Promise<{ path: string; added: boolean }> {
  const target = await normalizeProjectPath(projectPath);
  const added = await editConfig(home, (projects) => {
    if (indexOfPath(projects, target) >= 0) return false;
    projects.add(target);
    return true;
  });
  return { path: target, added };
}

/** Removes a project path; returns false when it was not listed. */
export async function removeProject(home: string, projectPath: string): Promise<{ path: string; removed: boolean }> {
  const target = await normalizeProjectPath(projectPath);
  const removed = await editConfig(home, (projects) => {
    const index = indexOfPath(projects, target);
    if (index < 0) return false;
    projects.items.splice(index, 1);
    return true;
  });
  return { path: target, removed };
}
