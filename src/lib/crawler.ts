import { Browser, Page } from "playwright-core";

export interface PageData {
  url: string;
  title: string;
  description: string;
  content: string | null;
  lastModified?: string;
  publicationDate?: string;
}

// Either a plain prefix string (legacy behavior) or a predicate function,
// for sites where a simple prefix can't distinguish articles from list pages.
export type ArticleUrlMatcher = string | ((url: string) => boolean);

export type PublicationDateExtractor = (
  page: Page,
) => Promise<string | undefined>;

function matchesTarget(url: string, target?: ArticleUrlMatcher): boolean {
  if (!target) return true;
  return typeof target === "function" ? target(url) : url.startsWith(target);
}

// crawlPage now accepts an existing browser instance
export async function crawlPage(
  browser: Browser,
  url: string,
  startOrigin?: string,
  visited?: Set<string>,
  targetSubdirectory?: ArticleUrlMatcher,
  extractPublicationDate?: PublicationDateExtractor,
  contentSelector?: string,
): Promise<PageData | null> {
  if (!url) {
    return null;
  }

  const page = await browser.newPage();
  try {
    const response = await page.goto(url, {
      waitUntil: "networkidle",
      timeout: 30000, // networkidle waits for client-side JS to finish fetching/rendering content
    });

    // Check if the page loaded successfully
    if (!response || !response.ok()) {
      console.warn(`Failed to load ${url}: Status ${response?.status()}`);
      await page.close();
      return null;
    }
    // Capture the final URL (after any redirects)
    const finalUrl = response.url();
    if (finalUrl !== url) {
      console.log(`Redirected to: ${finalUrl}`);

      // Enforce same-origin policy for redirects BEFORE scraping
      if (startOrigin && new URL(finalUrl).origin !== startOrigin) {
        console.warn(`Ingestion skipped due to off-origin redirect`);
        return null;
      }

      // Skip scraping if the final URL has already been visited
      if (visited && visited.has(finalUrl)) {
        console.log(`Ingestion skipped due to already visited redirect`);
        return null;
      }
    }

    const lastModified = response.headers()["last-modified"]; // to check whether to crawl again

    // Skip scraping if the final URL is outside the target subdirectory
    if (!matchesTarget(finalUrl, targetSubdirectory)) {
      console.log(`Content scraping skipped (outside subdirectory)`);
      const title = await page.title();
      return {
        url: finalUrl,
        title,
        description: "",
        content: null,
        lastModified,
      };
    }

    const data = await page.evaluate(
      ({ finalUrl, lastModified, contentSelector }) => {
        const selected = contentSelector
          ? document.querySelector(contentSelector)
          : null;
        const main = document.querySelector("main");
        const article = document.querySelector("article");
        const content = (
          (selected ?? main ?? article ?? document.body) as HTMLElement
        ).innerText;
        const title = document.title;
        const metaDescription = document.querySelector(
          'meta[name="description"]',
        );
        const description = metaDescription
          ? (metaDescription as HTMLMetaElement).content
          : "";

        return {
          url: finalUrl,
          title,
          description,
          content,
          lastModified,
        };
      },
      { finalUrl, lastModified, contentSelector },
    );

    let publicationDate: string | undefined;
    if (extractPublicationDate) {
      try {
        publicationDate = await extractPublicationDate(page);
      } catch (error) {
        console.warn(
          `Failed to extract publication date for ${finalUrl}:`,
          error,
        );
      }
    }

    return { ...data, publicationDate };
  } catch (error) {
    console.error(`Failed to crawl ${url}:`, error);
    return null;
  } finally {
    await page.close();
  }
}

// extractLinks now accepts an existing browser instance
export async function extractLinks(
  browser: Browser,
  url: string,
  removeQueryParams: boolean = false,
  queryParamExceptions: string[] = [],
): Promise<string[]> {
  if (!url) {
    return [];
  }

  const page = await browser.newPage();
  try {
    await page.goto(url, { waitUntil: "domcontentloaded" });

    const pageOrigin = new URL(url).origin;

    const links = await page.evaluate(
      ({ pageOrigin, removeQueryParams, queryParamExceptions }) => {
        const allLinks = Array.from(document.querySelectorAll("a"));
        const internalLinks = new Set<string>();

        const ignoredExtensions = [
          ".pdf",
          ".jpg",
          ".jpeg",
          ".png",
          ".gif",
          ".zip",
          ".docx",
          ".xlsx",
          ".pptx",
        ]; // crawler.spec.ts tests `.pdf` only, though

        for (const link of allLinks) {
          // Convert into absolute path by attaching `document.baseURI`, which is typically the current directory.
          const urlObj = new URL(link.href, document.baseURI);

          // Remove the hash from the URL
          urlObj.hash = "";

          // Optionally remove query parameters, unless this exact URL is
          // exempted (e.g. a page that isn't reachable without its query string)
          if (
            removeQueryParams &&
            !queryParamExceptions.includes(urlObj.href)
          ) {
            urlObj.search = "";
          }

          const absoluteUrl = urlObj.href;
          const pathname = urlObj.pathname.toLowerCase();

          // Check if it ends with an ignored extension
          if (ignoredExtensions.some((ext) => pathname.endsWith(ext))) {
            continue;
          }

          // Keep link URLs only if it's in the same origin
          if (urlObj.origin === pageOrigin) {
            internalLinks.add(absoluteUrl);
          }
        }

        return Array.from(internalLinks);
      },
      { pageOrigin, removeQueryParams, queryParamExceptions },
    ); // Pass the page's origin from Node.js to the browser context.

    return links;
  } catch (error) {
    console.error(`Failed to extract links from ${url}:`, error);
    return [];
  } finally {
    await page.close();
  }
}

// Helper to get the correct browser instance based on the environment
async function getBrowser(): Promise<Browser> {
  if (process.env.VERCEL) {
    // Production (Vercel)
    const chromium = require("@sparticuz/chromium-min");
    const { chromium: playwright } = require("playwright-core");

    // Dynamically detect architecture to select the correct binary pack
    const arch = process.arch === "arm64" ? "arm64" : "x64";
    console.log(`Detected architecture: ${process.arch}, using ${arch} pack.`);

    const packUrl = `https://github.com/Sparticuz/chromium/releases/download/v143.0.4/chromium-v143.0.4-pack.${arch}.tar`;

    return await playwright.launch({
      args: chromium.args,
      defaultViewport: chromium.defaultViewport,
      executablePath: await chromium.executablePath(packUrl),
      headless: chromium.headless,
    });
  } else {
    // Local development
    const { chromium } = require("playwright");
    return await chromium.launch();
  }
}

export interface CrawlSiteOptions {
  extractPublicationDate?: PublicationDateExtractor;
  // Filters which discovered links get enqueued at all (distinct from
  // targetSubdirectory, which only gates content-scraping eligibility).
  linkScope?: ArticleUrlMatcher;
  // Exact absolute URLs (including query string) that must be preserved
  // verbatim when removeQueryParams is true, for pages that are not
  // reachable without their query string.
  queryParamExceptions?: string[];
  // CSS selector tried before the generic main -> article -> body chain,
  // for sites whose template wrapper isn't reliably the first <article> in
  // DOM order (e.g. a page with multiple <article> elements).
  contentSelector?: string;
}

// crawlWebsite now manages the browser lifecycle
export async function crawlWebsite(
  startUrl: string | string[],
  limit: number = 1000,
  onPageCrawled?: (page: PageData) => Promise<void>,
  targetSubdirectory?: ArticleUrlMatcher,
  removeQueryParams: boolean = false,
  siteOptions?: CrawlSiteOptions,
  initialState?: { queue: string[]; visited: string[] },
  onFrontierUpdate?: (event: {
    discovered: string[];
    visitedUrls: string[];
  }) => Promise<void>,
): Promise<Set<string>> {
  const browser = await getBrowser();
  const startUrls = Array.isArray(startUrl) ? startUrl : [startUrl];
  const startOrigin = new URL(startUrls[0]).origin;

  // URLs to visit (using a Set to automatically prevent duplicate queuing).
  // Resuming from initialState just adds to the same seed set: a URL already
  // in initialState.visited is naturally skipped below, so with no
  // initialState (or an empty frontier table) this is byte-identical to before.
  const queue = new Set<string>([
    ...startUrls,
    ...(initialState?.queue ?? []),
  ]);
  // URLs that have already been processed
  const visited = new Set<string>(initialState?.visited ?? []);
  let crawledCount = 0;

  const notifyFrontierUpdate = async (event: {
    discovered: string[];
    visitedUrls: string[];
  }) => {
    if (!onFrontierUpdate) return;
    try {
      await onFrontierUpdate(event);
    } catch (error) {
      console.warn(`Failed to record frontier update:`, error);
    }
  };

  try {
    while (queue.size > 0 && crawledCount < limit) {
      // Get the next URL to crawl (FIFO order preserved by Set iterator)
      const currentUrl = queue.values().next().value;
      queue.delete(currentUrl);

      if (visited.has(currentUrl)) {
        continue; // Skip if we've already visited this URL
      }

      // 1. Get the content of the page with the shared browser instance
      console.log(`Crawling: ${currentUrl}`);
      // Mark the requested URL as visited
      visited.add(currentUrl);
      const pageData = await crawlPage(
        browser,
        currentUrl,
        startOrigin,
        visited,
        targetSubdirectory,
        siteOptions?.extractPublicationDate,
        siteOptions?.contentSelector,
      );
      if (pageData) {
        crawledCount++;
        // Also mark the FINAL URL as visited to avoid re-crawling it later
        visited.add(pageData.url);

        // 2. Process page content with the callback
        if (onPageCrawled) {
          await onPageCrawled(pageData);
        }
        // 3. Find all the links on the page with the shared browser instance
        const links = await extractLinks(
          browser,
          pageData.url,
          removeQueryParams,
          siteOptions?.queryParamExceptions,
        );
        // 4. Add new, unvisited, in-scope links to the queue
        const discovered: string[] = [];
        for (const link of links) {
          if (visited.has(link)) continue;
          if (
            siteOptions?.linkScope &&
            !matchesTarget(link, siteOptions.linkScope)
          ) {
            continue;
          }
          queue.add(link);
          discovered.push(link);
        }

        // Both pre- and post-redirect URLs, mirroring the double
        // visited.add calls above, so a resume doesn't re-fetch either.
        const visitedUrls =
          currentUrl === pageData.url
            ? [currentUrl]
            : [currentUrl, pageData.url];
        await notifyFrontierUpdate({ discovered, visitedUrls });
      } else {
        // pageData is null (dead link, off-origin redirect, already-visited
        // redirect) -- still record currentUrl as visited so it isn't
        // retried on every resume.
        await notifyFrontierUpdate({ discovered: [], visitedUrls: [currentUrl] });
      }
      console.log(
        `${Math.round((visited.size / (visited.size + queue.size)) * 100)}% complete (${visited.size} pages have been crawled)`,
      );
    }
  } finally {
    await browser.close();
  }
  return visited;
}
