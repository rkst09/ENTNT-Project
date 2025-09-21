// src/mocks/handlers.js
import { http, HttpResponse } from "msw";
import { db } from "../db";
import { v4 as uuidv4 } from "uuid";

// === Config from Vite env ===
const MIN_LATENCY = Number(import.meta.env.VITE_MIN_LATENCY) || 200;
const MAX_LATENCY = Number(import.meta.env.VITE_MAX_LATENCY) || 1200;
const WRITE_ERROR_RATE = Number(import.meta.env.VITE_WRITE_ERROR_RATE) || 0.08;

// === Helpers ===
async function sleepRandom() {
  const t =
    Math.floor(Math.random() * (MAX_LATENCY - MIN_LATENCY + 1)) + MIN_LATENCY;
  return new Promise((res) => setTimeout(res, t));
}

function maybeFailWrite() {
  return Math.random() < WRITE_ERROR_RATE;
}

function applyJobFilters(items, { search, status, sort }) {
  let res = items;
  if (search) {
    const s = search.toLowerCase();
    res = res.filter(
      (j) =>
        j.title.toLowerCase().includes(s) ||
        (j.tags || []).some((t) => t.toLowerCase().includes(s))
    );
  }
  if (status) {
    res = res.filter((j) => j.status === status);
  }
  if (sort) {
    if (sort === "order") res = res.sort((a, b) => a.order - b.order);
    if (sort === "title") res = res.sort((a, b) => a.title.localeCompare(b.title));
  } else {
    res = res.sort((a, b) => a.order - b.order);
  }
  return res;
}

// === Handlers ===
export const handlers = [
  // GET /jobs
  http.get("/jobs", async ({ request }) => {
    await sleepRandom();
    const url = new URL(request.url);
    const search = url.searchParams.get("search") || "";
    const status = url.searchParams.get("status") || "";
    const page = parseInt(url.searchParams.get("page") || "1", 10);
    const pageSize = parseInt(url.searchParams.get("pageSize") || "20", 10);
    const sort = url.searchParams.get("sort") || "order";

    const all = await db.jobs.toArray();
    const filtered = applyJobFilters(all, { search, status, sort });
    const start = (page - 1) * pageSize;
    const paginated = filtered.slice(start, start + pageSize);

    return HttpResponse.json({
      data: paginated,
      meta: { total: filtered.length, page, pageSize },
    });
  }),

  // POST /jobs
  http.post("/jobs", async ({ request }) => {
    await sleepRandom();
    if (maybeFailWrite()) {
      return HttpResponse.json({ message: "Simulated write error" }, { status: 500 });
    }
    const body = await request.json();
    const id = uuidv4();
    const highestOrder = (await db.jobs.orderBy("order").last())?.order ?? 0;
    const job = {
      id,
      title: body.title,
      slug:
        body.slug ??
        body.title?.toLowerCase().replace(/[^\w]+/g, "-").replace(/(^-|-$)/g, ""),
      status: body.status ?? "active",
      tags: body.tags ?? [],
      order: typeof body.order === "number" ? body.order : highestOrder + 1,
    };
    await db.jobs.put(job);
    return HttpResponse.json(job, { status: 201 });
  }),

  // PATCH /jobs/:id
  http.patch("/jobs/:id", async ({ params, request }) => {
    await sleepRandom();
    if (maybeFailWrite()) {
      return HttpResponse.json({ message: "Simulated write error" }, { status: 500 });
    }
    const { id } = params;
    const body = await request.json();
    const existing = await db.jobs.get(id);
    if (!existing) return HttpResponse.json({ message: "Not found" }, { status: 404 });
    const updated = { ...existing, ...body };
    await db.jobs.put(updated);
    return HttpResponse.json(updated);
  }),

  // PATCH /jobs/:id/reorder
  http.patch("/jobs/:id/reorder", async ({ params, request }) => {
    await sleepRandom();
    const { id } = params;
    const { fromOrder, toOrder } = await request.json();

    if (maybeFailWrite()) {
      return HttpResponse.json({ message: "Simulated reorder failure" }, { status: 500 });
    }

    const jobs = await db.jobs.orderBy("order").toArray();
    const target = jobs.find((j) => j.id === id);
    if (!target) return HttpResponse.json({ message: "Not found" }, { status: 404 });

    const others = jobs.filter((j) => j.id !== id).sort((a, b) => a.order - b.order);
    const newIndex = Math.max(0, Math.min(toOrder, others.length));
    others.splice(newIndex, 0, { ...target, order: toOrder });

    await db.transaction("rw", db.jobs, async () => {
      for (let i = 0; i < others.length; i++) {
        await db.jobs.update(others[i].id, { order: i });
      }
    });

    const updated = await db.jobs.get(id);
    return HttpResponse.json({ success: true, job: updated });
  }),

  // GET /candidates
  http.get("/candidates", async ({ request }) => {
    await sleepRandom();
    const url = new URL(request.url);
    const search = (url.searchParams.get("search") || "").toLowerCase();
    const stage = url.searchParams.get("stage") || "";
    const page = parseInt(url.searchParams.get("page") || "1", 10);
    const pageSize = parseInt(url.searchParams.get("pageSize") || "20", 10);

    let all = await db.candidates.toArray();
    if (search) {
      all = all.filter(
        (c) => c.name.toLowerCase().includes(search) || c.email.toLowerCase().includes(search)
      );
    }
    if (stage) {
      all = all.filter((c) => c.stage === stage);
    }
    const start = (page - 1) * pageSize;
    const pageData = all.slice(start, start + pageSize);

    return HttpResponse.json({
      data: pageData,
      meta: { total: all.length, page, pageSize },
    });
  }),

  // POST /candidates
  http.post("/candidates", async ({ request }) => {
    await sleepRandom();
    if (maybeFailWrite()) {
      return HttpResponse.json({ message: "Simulated write error" }, { status: 500 });
    }
    const body = await request.json();
    const candidate = {
      id: uuidv4(),
      name: body.name,
      email: body.email,
      jobId: body.jobId ?? null,
      stage: body.stage ?? "applied",
    };
    await db.candidates.put(candidate);
    await db.timeline.add({
      candidateId: candidate.id,
      ts: Date.now(),
      type: "created",
      data: {},
    });
    return HttpResponse.json(candidate, { status: 201 });
  }),

  // PATCH /candidates/:id
  http.patch("/candidates/:id", async ({ params, request }) => {
    await sleepRandom();
    if (maybeFailWrite()) {
      return HttpResponse.json({ message: "Simulated write error" }, { status: 500 });
    }
    const { id } = params;
    const body = await request.json();
    const existing = await db.candidates.get(id);
    if (!existing) return HttpResponse.json({ message: "Not found" }, { status: 404 });
    const updated = { ...existing, ...body };
    await db.candidates.put(updated);
    await db.timeline.add({
      candidateId: id,
      ts: Date.now(),
      type: "stage_change",
      data: { to: updated.stage },
    });
    return HttpResponse.json(updated);
  }),

  // GET /candidates/:id/timeline
  http.get("/candidates/:id/timeline", async ({ params }) => {
    await sleepRandom();
    const { id } = params;
    const items = await db.timeline.where({ candidateId: id }).sortBy("ts");
    return HttpResponse.json({ data: items });
  }),

  // GET /assessments/:jobId
  http.get("/assessments/:jobId", async ({ params }) => {
    await sleepRandom();
    const { jobId } = params;
    const assessment = await db.assessments.where({ jobId }).first();
    if (!assessment) return HttpResponse.json({ message: "Not found" }, { status: 404 });
    return HttpResponse.json(assessment);
  }),

  // PUT /assessments/:jobId
  http.put("/assessments/:jobId", async ({ params, request }) => {
    await sleepRandom();
    if (maybeFailWrite()) {
      return HttpResponse.json({ message: "Simulated write error" }, { status: 500 });
    }
    const { jobId } = params;
    const body = await request.json();
    let a = await db.assessments.where({ jobId }).first();
    if (a) {
      const newA = { ...a, ...body };
      await db.assessments.put(newA);
      return HttpResponse.json(newA);
    } else {
      const newAssessment = { id: uuidv4(), jobId, questions: body.questions || [] };
      await db.assessments.put(newAssessment);
      return HttpResponse.json(newAssessment, { status: 201 });
    }
  }),

  // POST /assessments/:jobId/submit
  http.post("/assessments/:jobId/submit", async ({ params, request }) => {
    await sleepRandom();
    if (maybeFailWrite()) {
      return HttpResponse.json({ message: "Simulated write error" }, { status: 500 });
    }
    const { jobId } = params;
    const body = await request.json(); // { candidateId, answers }
    const assessment = await db.assessments.where({ jobId }).first();
    if (!assessment) return HttpResponse.json({ message: "No assessment for job" }, { status: 404 });
    const submission = {
      assessmentId: assessment.id,
      candidateId: body.candidateId,
      ts: Date.now(),
      response: body.answers,
    };
    await db.submissions.add(submission);
    await db.timeline.add({
      candidateId: body.candidateId,
      ts: Date.now(),
      type: "assessment_submitted",
      data: { jobId },
    });
    return HttpResponse.json({ success: true }, { status: 201 });
  }),
];
