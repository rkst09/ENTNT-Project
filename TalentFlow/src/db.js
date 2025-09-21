// src/db.js
import Dexie from "dexie";
import { v4 as uuidv4 } from "uuid";
import { faker } from "@faker-js/faker";

/**
 * Dexie database for Talentflow (IndexedDB persistence)
 *
 * Stores:
 *  - jobs: { id, title, slug, status, tags, order, createdAt, updatedAt }
 *  - candidates: { id, name, email, jobId, stage, createdAt, updatedAt }
 *  - assessments: { id, jobId, title, sections: [ ... ], questions: [ ... ], createdAt, updatedAt }
 *  - timeline: { ++id, candidateId, ts, type, data }
 *  - submissions: { ++id, assessmentId, candidateId, ts, response }
 */

export const DB_NAME = "talentflow-db-v1";
export const db = new Dexie(DB_NAME);

db.version(1).stores({
  jobs: "id, title, slug, status, order",
  candidates: "id, name, email, jobId, stage",
  assessments: "id, jobId",
  timeline: "++id, candidateId, ts",
  submissions: "++id, assessmentId, candidateId, ts"
});

// --- Helpers ---
const slugify = (s) =>
  s
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");

const sample = (arr) => arr[Math.floor(Math.random() * arr.length)];
const randomInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

const STAGES = ["applied", "screen", "tech", "offer", "hired", "rejected"];
const JOB_TAGS = ["design", "frontend", "backend", "devops", "product", "remote", "onsite", "contract"];

// --- Seeding function ---
export async function seedIfNeeded({ jobsCount = 25, candidatesCount = 1000, assessmentsCount = 50 } = {}) {
  // check if already seeded
  const existingJobs = await db.jobs.count();
  if (existingJobs > 0) {
    return { seeded: false, reason: "Already seeded" };
  }

  // 1) Jobs
  const jobs = [];
  for (let i = 1; i <= jobsCount; i++) {
    const title = `${faker.name.jobTitle()} ${i}`;
    const status = i % 4 === 0 ? "archived" : "active"; // mix archived
    const tags = [
      sample(JOB_TAGS),
      ...(Math.random() > 0.6 ? [sample(JOB_TAGS)] : [])
    ];
    jobs.push({
      id: uuidv4(),
      title,
      slug: slugify(title + "-" + i),
      status,
      tags,
      order: i - 1,
      createdAt: Date.now() - randomInt(0, 1000 * 60 * 60 * 24 * 30),
      updatedAt: Date.now()
    });
  }
  await db.jobs.bulkPut(jobs);

  // 2) Candidates (insert in chunks to avoid blocking)
  const candidates = [];
  for (let i = 1; i <= candidatesCount; i++) {
    const name = faker.name.fullName();
    const email = faker.internet.email();
    const job = sample(jobs);
    candidates.push({
      id: uuidv4(),
      name,
      email,
      jobId: job.id,
      stage: sample(STAGES),
      createdAt: Date.now() - randomInt(0, 1000 * 60 * 60 * 24 * 90),
      updatedAt: Date.now()
    });
  }
  const chunkSize = 200;
  for (let i = 0; i < candidates.length; i += chunkSize) {
    await db.candidates.bulkPut(candidates.slice(i, i + chunkSize));
  }

  // 3) Assessments
  const assessments = [];
  for (let i = 1; i <= assessmentsCount; i++) {
    const job = jobs[(i - 1) % jobs.length];
    const qCount = 10 + randomInt(0, 5);
    const questions = [];
    for (let q = 1; q <= qCount; q++) {
      questions.push({
        id: `q-${q}`,
        type: sample(["short_text", "long_text", "single_choice", "multi_choice", "number"]),
        label: faker.lorem.sentence(),
        required: Math.random() > 0.3,
        options: Math.random() > 0.5 ? ["Yes", "No", "Maybe"] : undefined,
        meta: {}
      });
    }
    assessments.push({
      id: uuidv4(),
      jobId: job.id,
      title: `Assessment ${faker.commerce.productName()}`,
      sections: [
        {
          id: `s-1`,
          title: "General",
          questionIds: questions.map((q) => q.id)
        }
      ],
      questions,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
  }
  await db.assessments.bulkPut(assessments);

  // 4) Minimal timeline entries
  const timeline = [];
  for (let i = 0; i < 100 && i < candidates.length; i++) {
    timeline.push({
      candidateId: candidates[i].id,
      ts: Date.now() - randomInt(0, 1000 * 60 * 60 * 24 * 30),
      type: "note",
      data: { text: "Initial contact - seeded" }
    });
  }
  if (timeline.length) await db.timeline.bulkPut(timeline);

  // 5) Submissions (empty responses)
  const submissions = [];
  for (let i = 0; i < Math.min(50, candidates.length); i++) {
    const candidate = candidates[i];
    const assessment = sample(assessments);
    submissions.push({
      assessmentId: assessment.id,
      candidateId: candidate.id,
      ts: Date.now() - randomInt(0, 1000 * 60 * 60 * 24 * 10),
      response: assessment.questions.slice(0, 3).map((q) => ({ qid: q.id, answer: faker.lorem.sentence() }))
    });
  }
  if (submissions.length) await db.submissions.bulkPut(submissions);

  return { seeded: true, jobsInserted: jobs.length, candidatesInserted: candidates.length, assessmentsInserted: assessments.length };
}

// Utility: clear DB (useful for testing)
export async function clearDb() {
  await db.delete();
  // recreate
  db.version(1).stores({
    jobs: "id, title, slug, status, order",
    candidates: "id, name, email, jobId, stage",
    assessments: "id, jobId",
    timeline: "++id, candidateId, ts",
    submissions: "++id, assessmentId, candidateId, ts"
  });
}
