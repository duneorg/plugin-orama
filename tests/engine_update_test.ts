/**
 * `update()` leaves the index as a fresh `build()` over the same pages would.
 */

import { assertEquals } from "@std/assert";
import type { InjectedSearchRecord, PageIndex } from "@dune/plugin-api";
import { createOramaEngine } from "../src/engine.ts";

const bodies = new Map<string, string>();
let mtime = 1;
const page = (
  name: string,
  title: string,
  body: string,
  extra: Partial<PageIndex> = {},
): PageIndex => {
  bodies.set(`${name}:${extra.language ?? "en"}`, body);
  return {
    sourcePath: `${name}/default${extra.language === "de" ? ".de" : ""}.md`,
    route: `/${name}`,
    language: "en",
    format: "md",
    template: "page",
    title,
    navTitle: title,
    date: null,
    published: true,
    status: "published",
    visible: true,
    routable: true,
    isModule: false,
    order: 0,
    depth: 1,
    parentPath: null,
    taxonomy: {},
    mtime: mtime++,
    hash: "",
    ...extra,
  } as PageIndex;
};
const rec = (route: string, body: string): InjectedSearchRecord => ({
  route,
  title: route,
  body,
});

const loadText = (p: PageIndex) =>
  Promise.resolve(bodies.get(`${p.route.slice(1)}:${p.language}`) ?? "");
const make = (pages: PageIndex[], records: InjectedSearchRecord[]) =>
  createOramaEngine({}, pages, { loadText, injectedRecords: records });

const QUERIES = [
  "zebrafish",
  "wombat",
  "kangaroo",
  "alpha",
  "beta",
  "gamma",
  "pdf",
];
const view = async (e: ReturnType<typeof make>) => {
  const out: Record<string, string[]> = {};
  for (const q of QUERIES) {
    out[q] = (await e.search(q, 50)).map((r) =>
      `${r.page.route}:${r.page.language}`
    ).sort();
  }
  return out;
};

Deno.test("update() equals a fresh build after every kind of change", async () => {
  const records = [rec("/pdf/1", "kangaroo pdf")];
  let pages = [
    page("a", "Alpha", "zebrafish alpha"),
    page("b", "Beta", "wombat beta"),
    page("c", "Gamma", "plain gamma"),
  ];
  const engine = make(pages, records);
  await engine.build();
  const snapshot = (p: PageIndex[]) => JSON.stringify(p);
  let before = pages;

  const step = async (label: string, change: () => void) => {
    const old = before;
    change();
    const key = (p: PageIndex) => `${p.sourcePath}`;
    const oldByKey = new Map(old.map((p) => [key(p), p]));
    const upsert = pages.filter((p) =>
      snapshot([oldByKey.get(key(p)) as PageIndex]) !== snapshot([p])
    );
    const remove = old.filter((p) => !pages.some((n) => key(n) === key(p)));
    for (const p of upsert) {
      const o = oldByKey.get(key(p));
      if (o && o.route !== p.route) remove.push(o);
    }
    await engine.update!({
      pages,
      upsert,
      remove,
      injected: { all: records, upsert: [...records], remove: [] },
    });
    before = pages;
    const fresh = make(pages, records);
    await fresh.build();
    assertEquals(await view(engine), await view(fresh), label);
  };

  await step("body edited", () => {
    pages = pages.map((p) =>
      p.route === "/a" ? page("a", "Alpha", "wombat alpha") : p
    );
  });
  await step("page added", () => {
    pages = [...pages, page("d", "Delta", "zebrafish delta")];
  });
  await step("page removed", () => {
    pages = pages.filter((p) => p.route !== "/a");
  });
  await step("page unpublished", () => {
    pages = pages.map((p) =>
      p.route === "/d" ? { ...p, published: false, mtime: mtime++ } : p
    );
  });
  await step("page moved", () => {
    pages = pages.map((p) =>
      p.route === "/c" ? { ...p, route: "/moved", mtime: mtime++ } : p
    );
    bodies.set("moved:en", "plain gamma");
  });
  await step("a translation added next to a page", () => {
    pages = [
      ...pages,
      page("b", "Beta DE", "zebrafish beta", { language: "de" }),
    ];
  });
  await step("the page next to a translation edited", () => {
    pages = pages.map((p) =>
      p.route === "/b" && p.language === "en"
        ? page("b", "Beta", "kangaroo beta")
        : p
    );
  });
  await step("nothing", () => {});
});

Deno.test("update() before build() throws, so Dune builds instead", async () => {
  const engine = make([], []);
  let thrown = false;
  await engine.update!({
    pages: [],
    upsert: [],
    remove: [],
    injected: { all: [], upsert: [], remove: [] },
  }).catch(() => thrown = true);
  assertEquals(thrown, true);
});
