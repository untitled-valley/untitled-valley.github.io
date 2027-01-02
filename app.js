"use strict";
/* Reads progress.json every 30 seconds. Loaded values are only ever used as text. */
(() => {
  const POLL_MS = 30_000;
  const OLD_AFTER_MIN = 60;
  const LEGS = [["done", "Done"], ["in_progress", "Under way"], ["next", "Next"], ["later", "Later"]];

  const $ = (id) => document.getElementById(id);
  const make = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };

  let data = null;
  let reachable = true;
  let lastBody = "";

  /* ---- checking ---- */
  const isText = (v) => typeof v === "string";
  const isTime = (v) => isText(v) && !Number.isNaN(Date.parse(v));
  const rows = (v, ...keys) => Array.isArray(v) && v.every((r) => r && keys.every((k) => isText(r[k])));
  function usable(d) {
    return Boolean(d) && d.schema === 1 && isTime(d.generated_at)
      && ["title", "headline", "summary", "stage"].every((k) => isText(d[k]))
      && d.focus && isTime(d.focus.as_of) && isText(d.focus.lead) && rows(d.focus.items, "title", "detail")
      && rows(d.milestones, "title", "detail", "status") && rows(d.activity, "at", "text")
      && rows(d.pillars, "name", "text", "note") && Array.isArray(d.making) && d.making.every(isText)
      && Boolean(d.engine) && isText(d.engine.state);
  }

  /* ---- time in words ---- */
  function ago(iso) {
    const min = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
    const say = (n, unit) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
    if (min < 1) return "just now";
    if (min < 60) return say(min, "minute");
    if (min < 1440) return say(Math.floor(min / 60), "hour");
    return say(Math.floor(min / 1440), "day");
  }
  const isOld = () => Date.now() - Date.parse(data.generated_at) > OLD_AFTER_MIN * 60_000;
  // A plain date is the same day everywhere. A full time is shown in the reader's own zone.
  const dayOf = (iso) => new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "long", year: "numeric", timeZone: iso.length === 10 ? "UTC" : undefined,
  }).format(new Date(iso));
  const clockOf = (iso) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

  /* ---- drawing the page ---- */
  function render() {
    document.title = `${data.title}: progress`;
    document.querySelectorAll("[data-text]").forEach((n) => setText(n, data[n.dataset.text]));
    setText($("lead"), data.focus.lead);

    $("focus").replaceChildren(...data.focus.items.map((item) => {
      const row = make("div");
      row.append(make("dt", item.title), make("dd", item.detail));
      return row;
    }));

    const days = new Map();
    for (const entry of data.activity.slice(0, 12)) {
      const day = dayOf(entry.at);
      if (!days.has(day)) days.set(day, []);
      days.get(day).push(entry);
    }
    $("activity").replaceChildren(...[...days].map(([day, entries]) => {
      const group = make("li");
      const list = make("ul", undefined, "day");
      list.append(...entries.map((e) => make("li", e.at.length === 10 ? e.text : `${e.text} At ${clockOf(e.at)} your time.`)));
      group.append(make("time", day), list);
      return group;
    }));

    $("pillars").replaceChildren(...data.pillars.map((p) => {
      const block = make("article", undefined, "pillar");
      block.append(make("h3", p.name));
      block.append(make("p", p.text));
      if (p.note) block.append(make("p", `${p.note}.`, "note"));
      return block;
    }));
    $("making-text").replaceChildren(...data.making.map((p) => make("p", p)));

    let index = 0;
    $("legs").replaceChildren(...LEGS.flatMap(([status, label]) => {
      const list = data.milestones.filter((m) => m.status === status);
      if (!list.length) return [];
      const leg = make("div", undefined, `leg ${status}`);
      const ol = make("ol");
      const sway = () => (0.5 + 0.5 * Math.sin(index * 0.72 - 0.9)).toFixed(3);
      leg.style.setProperty("--sway", sway());
      for (const m of list) {
        const li = make("li");
        li.style.setProperty("--sway", sway());
        index += 1;
        li.append(make("span", undefined, "mark"), make("strong", m.title), make("p", m.detail));
        ol.append(li);
      }
      leg.append(make("h3", label), ol);
      return [leg];
    }));
    plot();
  }

  /* The road runs past every milestone: paved behind us, a dashed track ahead. */
  function plot() {
    const svg = $("track");
    const box = $("map").getBoundingClientRect();
    const at = [...document.querySelectorAll(".mark")].map((mark) => {
      const r = mark.getBoundingClientRect();
      const leg = mark.closest(".leg");
      return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top,
        below: mark.parentElement.lastElementChild.getBoundingClientRect().bottom - box.top,
        paved: leg.classList.contains("done") || leg.classList.contains("in_progress") };
    });
    if (at.length < 2) { svg.replaceChildren(); return; }
    const curve = (points) => points.reduce((d, p, i) => {
      if (i === 0) return `M${p.x} ${p.y}`;
      const q = points[i - 1];
      // When the road turns right it first runs down beside the text, then crosses below it.
      const from = p.x > q.x && q.below ? Math.min(q.below, p.y - 24) : q.y;
      const bend = (p.y - from) * (from === q.y ? 0.5 : 0.75);
      return `${d}L${q.x} ${from}C${q.x} ${from + bend} ${p.x} ${p.y - bend} ${p.x} ${p.y}`;
    }, "");
    const shape = (className, d) => {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("class", className);
      path.setAttribute("d", d);
      return path;
    };
    // Strips of farmland on both sides, bending a little where they meet the road.
    const wide = box.width + 800;
    const edge = (i) => {
      const p = at[i];
      return [[p.x - wide, p.y - 70 * Math.sin(i * 2.1 + 1)], [p.x, p.y], [p.x + wide, p.y + 70 * Math.sin(i * 1.7)]];
    };
    const fields = at.slice(1).map((_, i) => shape(`field${i % 2 ? " dark" : ""}`,
      `M${[...edge(i), ...edge(i + 1).reverse()].map((c) => c.join(" ")).join("L")}Z`));
    const turn = at.filter((p) => p.paved).length;
    const behind = turn > 0 ? curve(at.slice(0, turn)) : "";
    const ahead = turn < at.length ? curve(at.slice(Math.max(0, turn - 1))) : "";
    svg.replaceChildren(...fields,
      ...(ahead ? [shape("edge ahead", ahead), shape("paving ahead", ahead)] : []),
      ...(behind ? [shape("edge", behind), shape("paving", behind)] : []));
  }

  function renderEngine() {
    const e = data.engine;
    const old = isOld() || !reachable;
    const number = (n) => n.toLocaleString("en-GB");
    const counted = e.state === "running" && Number.isInteger(e.step) && Number.isInteger(e.total) && e.total > 0;
    let state = "There is no current reading from the engine build.";
    let note = "";
    if (e.state === "running") {
      state = old ? "Unreal Engine 5.9 was compiling at the last update." : "Unreal Engine 5.9 is compiling on our PC.";
      note = counted
        ? `${number(e.step)} of ${number(e.total)} steps in the current stage. The build has several stages and the count starts again with each one, so this is not the total.`
        : "The current stage does not report a step count.";
    } else if (e.state === "finished") {
      state = "Unreal Engine 5.9 has finished building.";
    } else if (e.state === "failed") {
      state = "The latest engine build stopped before it finished.";
      note = "That is a normal part of setting up. The next attempt will show here.";
    }
    if (isTime(e.changed_at) && e.state !== "unknown") note += ` Last activity ${ago(e.changed_at)}.`;
    setText($("engine-state"), state);
    setText($("engine-note"), note.trim());
    $("gauge").hidden = !counted;
    if (counted) $("gauge").firstElementChild.style.width = `${(e.step / e.total) * 100}%`;
  }

  function renderFreshness() {
    if (!data) return;
    setText($("freshness"), `Updated ${ago(data.generated_at)}`);
    let notice = "";
    if (!reachable) notice = `The live update could not be loaded. You are seeing a saved copy from ${ago(data.generated_at)}. This page keeps trying.`;
    else if (isOld()) notice = `This information is old. It was last updated ${ago(data.generated_at)}, so things may have moved on.`;
    if (notice.includes("just now")) notice = notice.replace("from just now", "made moments ago");
    setText($("notice"), notice);
    $("notice").hidden = !notice;
    renderEngine();
  }

  function accept(next) {
    // Never swap newer data for an older cached copy.
    if (data && Date.parse(next.generated_at) < Date.parse(data.generated_at)) return;
    const body = JSON.stringify({ ...next, generated_at: 0, engine: 0 });
    data = next;
    if (body !== lastBody) { lastBody = body; render(); }
  }

  async function refresh() {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 10_000);
    try {
      const reply = await fetch("progress.json", { cache: "no-store", signal: stop.signal });
      if (!reply.ok) throw new Error("not available");
      const next = await reply.json();
      if (!usable(next)) throw new Error("not usable");
      reachable = true;
      accept(next);
    } catch {
      reachable = false;
    } finally {
      clearTimeout(timer);
    }
    renderFreshness();
  }

  try {
    const saved = JSON.parse($("snapshot").textContent);
    if (usable(saved)) accept(saved);
  } catch { /* the live file may still load */ }
  if (data) renderFreshness();
  else setText($("freshness"), "Waiting for the first update.");

  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  new ResizeObserver(plot).observe($("map"));
  document.fonts?.ready.then(plot);
})();
