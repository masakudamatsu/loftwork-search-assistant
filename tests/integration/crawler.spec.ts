import { test, expect, chromium, Browser } from "@playwright/test";
import { crawlPage, crawlWebsite, extractLinks } from "@/lib/crawler";
import { createServer, Server } from "http";
import type { AddressInfo } from "net";

const pageWithMain = "https://www.wikipedia.org";
const pageWithoutMain = "https://www.google.com";
const pageWithPdfLinks =
  "https://www.export-japan.co.jp/solution_services/text_production/";
const redirectUrl = {
  origin: "https://www.export-japan.co.jp/solution_services/writing/",
  destination:
    "https://www.export-japan.co.jp/solution_services/text_production/",
};
test.describe("crawlPage()", () => {
  let browser: Browser;

  test.beforeAll(async () => {
    browser = await chromium.launch();
  });

  test.afterAll(async () => {
    await browser.close();
  });
  // TODO: flaky, but works most of the time
  test("should extract content from the <main> tag", async () => {
    const result = await crawlPage(browser, pageWithMain);

    expect(result).not.toBeNull();
    // Check for content that is definitely in <main>
    expect(result?.content).toContain("Read Wikipedia in your language");

    // Check for content that is definitely NOT in <main> (e.g., in the footer)
    expect(result?.content).not.toContain("Terms of Use");
  });

  test("should fall back to the <body> tag if <main> does not exist", async () => {
    const result = await crawlPage(browser, pageWithoutMain);

    expect(result).not.toBeNull(); // TODO: flaky, but works most of the time
    // Check for content that is definitely in <body>
    expect(result?.content).toContain("Google");
    // Check that we get something.
    expect(result!.content.length).toBeGreaterThan(0);
  });

  test("should return empty content for a 404 page", async () => {
    // This is a known dead link on the site
    const url = "https://info.cern.ch/hypertext/WWW/TkWWW/BUGS";
    const result = await crawlPage(browser, url);
    expect(result).toBeNull();
  });

  test("should extract title and meta description", async () => {
    const result = await crawlPage(browser, pageWithMain);

    expect(result).not.toBeNull();
    // Wikipedia's title usually contains "Wikipedia"
    expect(result?.title).toContain("Wikipedia");
    // Wikipedia has a meta description
    expect(result?.description).toContain("encyclopedia");
  });

  test("should follow redirects and return the final URL", async () => {
    const result = await crawlPage(browser, redirectUrl.origin);

    expect(result).not.toBeNull();
    // The returned URL should be the one after redirect
    expect(result?.url).toBe(redirectUrl.destination);
  });
});

test.describe("crawlPage() with client-side-rendered content", () => {
  let browser: Browser;
  let server: Server;
  let fixtureUrl: string;

  // Local fixture, not a live site: reproduces loftwork.com/jp/work's failure
  // mode (shell HTML loads, then a fetch() call injects the real content)
  // with deterministic timing, instead of depending on a real site's timing.
  test.beforeAll(async () => {
    browser = await chromium.launch();

    server = createServer((req, res) => {
      if (req.url === "/cards") {
        setTimeout(() => {
          res.writeHead(200, { "Content-Type": "text/html" });
          res.end("<div>Case study card content</div>");
        }, 300);
        return;
      }

      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`
        <html>
          <body>
            <main><p>Page shell content</p></main>
            <script>
              fetch("/cards")
                .then((r) => r.text())
                .then((html) => {
                  document.querySelector("main").insertAdjacentHTML("beforeend", html);
                });
            </script>
          </body>
        </html>
      `);
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;
    fixtureUrl = `http://127.0.0.1:${port}/`;
  });

  test.afterAll(async () => {
    await browser.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  test("should include content fetched by client-side JS after initial load", async () => {
    const result = await crawlPage(browser, fixtureUrl);

    expect(result).not.toBeNull();
    expect(result?.content).toContain("Page shell content");
    expect(result?.content).toContain("Case study card content");
  });
});

test.describe("extractLinks()", () => {
  let browser: Browser;

  test.beforeAll(async () => {
    browser = await chromium.launch();
  });

  test.afterAll(async () => {
    await browser.close();
  });

  test("should extract internal links and exclude external ones", async () => {
    const url = "http://info.cern.ch";
    const links = await extractLinks(browser, url);

    // Check that an internal link is included
    expect(links).toContain(
      "http://info.cern.ch/hypertext/WWW/TheProject.html",
    );

    // Check that an external link is NOT included
    expect(links).not.toContain("http://home.web.cern.ch/about");
  });

  test("should strip URL fragments from extracted links", async () => {
    const url = "http://info.cern.ch/hypertext/WWW/TheProject.html";
    const links = await extractLinks(browser, url);

    for (const link of links) {
      expect(link).not.toContain("#");
    }
  });

  test("should exclude PDF links", async () => {
    const links = await extractLinks(browser, pageWithPdfLinks);
    // Should NOT find the PDF
    expect(links.some((link) => link.endsWith(".pdf"))).toBe(false);
  });

  test("should exclude links with different ports (origins)", async () => {
    const url = "http://info.cern.ch";
    const links = await extractLinks(browser, url);
    // Should NOT find the link with port 8001 even though it starts with the same hostname
    expect(links).not.toContain(
      "http://info.cern.ch:8001/nnsc.nsf.net:210/internet-resource-guide?library",
    );
  });
});

test.describe("crawlWebsite()", () => {
  test("should crawl a website up to a specified limit", async () => {
    const startUrl = "http://info.cern.ch/";
    const numberOfPages = 5;

    // We'll use a Map to collect the pages during the crawl, restoring our ability to assert on content
    const pages = new Map<string, any>();
    const visited = await crawlWebsite(
      startUrl,
      numberOfPages,
      async (page) => {
        pages.set(page.url, page);
      },
    );

    // Check that we crawled the correct number of pages
    expect(visited.size).toBeGreaterThanOrEqual(numberOfPages);
    // CRITICAL ASSERTION: We must have successfully processed 'numberOfPages' valid pages
    // This should fail if the crawler counts 404s against the limit
    expect(pages.size).toBe(numberOfPages);

    // Check that the start page was visited
    expect(visited.has(startUrl)).toBe(true);
    expect(pages.get(startUrl)?.content).toContain("the first website");

    // Check that we have content from a linked page
    const linkedPageUrl = "http://info.cern.ch/hypertext/WWW/TheProject.html";
    expect(visited.has(linkedPageUrl)).toBe(true);
    expect(pages.get(linkedPageUrl)?.content).toContain(
      "The WorldWideWeb (W3)",
    );
  });

  test("should call onPageCrawled for each discovered page", async () => {
    const startUrl = "http://info.cern.ch/";
    const numberOfPages = 3;
    const crawledPages: string[] = [];

    await crawlWebsite(startUrl, numberOfPages, async (page) => {
      crawledPages.push(page.url);
    });

    // Check that the callback was called for each page
    expect(crawledPages.length).toBe(numberOfPages);
    // Check that the start page was processed
    expect(crawledPages).toContain(startUrl);
  });

  // TODO: flaky, but works most of the time
  test("should handle redirects correctly with callbacks", async () => {
    // Crawl just the one page (limit 1)
    const pages = new Map<string, any>();
    const visited = await crawlWebsite(redirectUrl.origin, 1, async (page) => {
      pages.set(page.url, page);
    });
    // The processed PAGE content should only be associated with the final destination
    // because crawlPage returns the final URL
    expect(pages.has(redirectUrl.origin)).toBe(false);
    expect(pages.has(redirectUrl.destination)).toBe(true); // TODO: flaky, but works most of the time
    // The visited Set tracks all URLs encountered, including redirects
    expect(visited.has(redirectUrl.origin)).toBe(true);
    expect(visited.has(redirectUrl.destination)).toBe(true);
  });

  test("should skip processing if the final URL is on a different origin", async () => {
    // http://google.com redirects to https://www.google.com
    // The origins differ (protocol and subdomain), so it should be skipped.
    const startUrl = "http://google.com/";
    const processedPages: string[] = [];

    const visited = await crawlWebsite(startUrl, 1, async (page) => {
      processedPages.push(page.url);
    });

    // The start URL was visited (attempted)
    expect(visited.has(startUrl)).toBe(true);

    // The final URL should NOT be processed because it's a different origin
    expect(processedPages).toHaveLength(0);

    // The final URL should NOT be in the visited set (it was skipped before being added)
    // Note: We check if any URL in visited contains 'www.google.com'
    expect(
      Array.from(visited).some((url) => url.includes("www.google.com")),
    ).toBe(false);
  });

  test("should seed the crawl queue with multiple start URLs", async () => {
    // One seed is also a link discovered while crawling the other seed,
    // so this also exercises that a page is only ever crawled once.
    const startUrls = [
      "http://info.cern.ch/",
      "http://info.cern.ch/hypertext/WWW/TheProject.html",
    ];
    const numberOfPages = 5;

    const crawledUrls: string[] = [];
    const visited = await crawlWebsite(
      startUrls,
      numberOfPages,
      async (page) => {
        crawledUrls.push(page.url);
      },
    );

    // Both seed URLs were visited
    for (const seedUrl of startUrls) {
      expect(visited.has(seedUrl)).toBe(true);
    }

    // No page was processed more than once
    expect(new Set(crawledUrls).size).toBe(crawledUrls.length);
    expect(crawledUrls).toHaveLength(numberOfPages);
  });

  test("should traverse pages outside subdirectory but only scrape pages inside", async () => {
    const startUrl = "http://info.cern.ch/"; // Outside
    const targetSubdirectory = "http://info.cern.ch/hypertext/WWW/"; // Inside

    const scrapedPages: string[] = [];
    const visitedUrls: string[] = [];

    await crawlWebsite(
      startUrl,
      5,
      async (page) => {
        visitedUrls.push(page.url);
        if (page.content !== null) {
          scrapedPages.push(page.url);
        }
      },
      targetSubdirectory,
    );

    // 1. Start URL should be visited (to find links)
    expect(visitedUrls).toContain(startUrl);

    // 2. Start URL should NOT be scraped (content is null)
    expect(scrapedPages).not.toContain(startUrl);

    // 3. A page inside the subdirectory should be scraped
    const insidePage = "http://info.cern.ch/hypertext/WWW/TheProject.html";
    expect(scrapedPages).toContain(insidePage);
  });

  test("should skip URLs already marked visited in initialState", async () => {
    const startUrl = "http://info.cern.ch/";
    const crawledUrls: string[] = [];

    const visited = await crawlWebsite(
      startUrl,
      5,
      async (page) => {
        crawledUrls.push(page.url);
      },
      undefined,
      false,
      undefined,
      { queue: [], visited: [startUrl] },
    );

    // The start URL was seeded as already-visited, so it must not be re-crawled
    expect(crawledUrls).toHaveLength(0);
    // It's still reported as visited (carried over from initialState)
    expect(visited.has(startUrl)).toBe(true);
  });

  test("should crawl URLs seeded via initialState.queue even when the start URL is already visited", async () => {
    const startUrl = "http://info.cern.ch/";
    const resumedUrl = "http://info.cern.ch/hypertext/WWW/TheProject.html";
    const crawledUrls: string[] = [];

    await crawlWebsite(
      startUrl,
      1, // budget for exactly one page
      async (page) => {
        crawledUrls.push(page.url);
      },
      undefined,
      false,
      undefined,
      { queue: [resumedUrl], visited: [startUrl] },
    );

    // With startUrl pre-visited, the single crawl slot must go to the
    // resumed (previously-discovered-but-unvisited) URL, proving resumption
    // actually continues the frontier rather than just re-seeding the start.
    expect(crawledUrls).toEqual([resumedUrl]);
  });

  test("should fire onFrontierUpdate with discovered links and visitedUrls after a successful page", async () => {
    const startUrl = "http://info.cern.ch/";
    const events: Array<{ discovered: string[]; visitedUrls: string[] }> = [];

    await crawlWebsite(
      startUrl,
      1,
      undefined,
      undefined,
      false,
      undefined,
      undefined,
      async (event) => {
        events.push(event);
      },
    );

    expect(events).toHaveLength(1);
    expect(events[0].visitedUrls).toEqual([startUrl]);
    expect(events[0].discovered.length).toBeGreaterThan(0);
  });

  test("should fire onFrontierUpdate with an empty discovered list after a failed page", async () => {
    // http://google.com redirects off-origin to https://www.google.com,
    // so crawlPage returns null but the URL is still marked visited.
    const startUrl = "http://google.com/";
    const events: Array<{ discovered: string[]; visitedUrls: string[] }> = [];

    await crawlWebsite(
      startUrl,
      1,
      undefined,
      undefined,
      false,
      undefined,
      undefined,
      async (event) => {
        events.push(event);
      },
    );

    expect(events).toEqual([{ discovered: [], visitedUrls: [startUrl] }]);
  });

  test("should include both pre- and post-redirect URLs in a single onFrontierUpdate event", async () => {
    const events: Array<{ discovered: string[]; visitedUrls: string[] }> = [];

    await crawlWebsite(
      redirectUrl.origin,
      1,
      undefined,
      undefined,
      false,
      undefined,
      undefined,
      async (event) => {
        events.push(event);
      },
    );

    expect(events).toHaveLength(1);
    expect(events[0].visitedUrls).toHaveLength(2);
    expect(events[0].visitedUrls).toEqual(
      expect.arrayContaining([redirectUrl.origin, redirectUrl.destination]),
    );
  });

  test("should continue crawling even if onFrontierUpdate throws", async () => {
    const startUrl = "http://info.cern.ch/";
    const crawledUrls: string[] = [];
    let frontierUpdateCalls = 0;

    const visited = await crawlWebsite(
      startUrl,
      2,
      async (page) => {
        crawledUrls.push(page.url);
      },
      undefined,
      false,
      undefined,
      undefined,
      async () => {
        frontierUpdateCalls++;
        throw new Error("simulated frontier persistence failure");
      },
    );

    // Confirms onFrontierUpdate was actually wired up and invoked -- without
    // this, the test below would pass vacuously even with no implementation
    // at all, since a never-called callback can never abort anything.
    expect(frontierUpdateCalls).toBeGreaterThan(0);
    expect(crawledUrls).toHaveLength(2);
    expect(visited.size).toBeGreaterThanOrEqual(2);
  });
});
